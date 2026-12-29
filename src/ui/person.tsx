import { officeName } from "../engine/offices";
import { NO_CLAUSES, clauseText, clausesMatch, ncCost, template } from "../engine/clauses";
import { teamLabel } from "../engine/teamNames";
import { activityLabel } from "../engine/activity";
import { tr, perLang, tx } from "../i18n";
import { leaderPlace } from "../engine/placement";
import { askBackP, canReturn } from "../engine/boomerang";
import type { ExitRec } from "../engine/exits";
import { openDeep } from "./kit";
import { toReplace } from "../engine/exits";
import { replaceExit } from "./screens/Team";
import { BackOfficeCard } from "./screens/Budget";
import { useEffect, useRef, useState } from "react";
import { firstName } from "../engine/core";
import { fmt$, shortDate, teamOf, year, type GameState, type Person } from "../engine";
import { CNAME, LV, SKILLS, isManagement } from "../engine/data/people";
import { SkillRows, skillsOf } from "./skills";
import { LEAD_MIN, nextRound, joinedTitle } from "../engine/people";
import {
  localMarket,
  moraleParts,
  moraleTarget,
  severanceInfo,
  workPlace,
  MAX_MENTEES,
  TRAINING,
  craft,
  promoAcceptP,
  promoWant,
  barFor,
  canLeadTrack,
  hasNextLevel,
  maxLevel,
  core,
  eligible,
  learnSpeed,
  nextTitle,
  onProbation,
  perfOf,
  promoCase,
  quitHazard,
  severanceOf,
  statusOf,
  titleOf,
} from "../engine/people";
import { dispatch } from "./store";
import { RaiseButton } from "./RaiseButton";
import { ToolOptions } from "./ToolOptions";
import { techRank } from "../engine/data/roleTools";
import { techLevel } from "../engine/work";
import { vacLeft, vacAllow } from "../engine/vacation";
import { gearById } from "../engine/data/gear";
import { gearOutput } from "../engine/gear";
import { HOMES, carById } from "../engine/data/life";
import { income, outgoings } from "../engine/life";
import { Av, Backdrop, Bar, Chart, Pill } from "./kit";
import { Flag } from "./face";
import { sexOf } from "../engine/sex";
import { cityById } from "../engine/data/offices";
import { homeCity } from "../engine/homes";
import { deskNeed, roomIn } from "../engine/offices";
import { moveNeed, permitFor, permitLine } from "../engine/permits";
import { fairOffer, homeTie, livesIn, needsMove, relocCost, relocP } from "../engine/relocation";
import { marketRole } from "../engine/wages";
import { acquisitionSource } from "../engine/maHistory";

const tenure = (days: number) => {
  const y = Math.floor(days / 365),
    m = Math.floor((days % 365) / 30.4);
  return y ? `${y}y ${m}m` : m ? tr("{{m}} months", { m }) : tr("{{days}} days", { days });
};

/** The open card, listening for openPerson(id) from anywhere. */
export function PersonHost({ s, go }: { s: GameState; go: (x: string) => void }) {
  const [id, setId] = useState<string | null>(null);
  useEffect(() => {
    const f = (e: Event) => setId((e as CustomEvent).detail);
    addEventListener("sf:person", f);
    return () => removeEventListener("sf:person", f);
  }, []);
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && setId(null);
    addEventListener("keydown", k);
    return () => removeEventListener("keydown", k);
  }, []);
  const p = id ? s.people.find((x) => x.id === id) : null;
  const ex = !p && id ? (s.exits ?? []).filter((e) => e.id === id).pop() : undefined;
  if (!p && ex)
    return (
      <Backdrop close={() => setId(null)}>
        <div className="modal pcard" role="dialog" aria-label={tr("{{name}}, former employee", { name: ex.name })}>
          <FormerCard s={s} e={ex} />
          <div className="row" style={{ justifyContent: "flex-end" }}>
            <button className="btn sm primary" onClick={() => setId(null)}>
              {tr("Close")}
            </button>
          </div>
        </div>
      </Backdrop>
    );
  if (!p) return null;
  const others = s.people;
  const i = others.indexOf(p);
  return (
    <Backdrop close={() => setId(null)}>
      <div className="modal pcard" role="dialog" aria-label={tr("{{name}} card", { name: p.name })}>
        <PersonCard s={s} p={p} />
        <div className="row between">
          <div className="row">
            <button className="btn sm ghost" disabled={i <= 0} onClick={() => setId(others[i - 1].id)}>
              {tr("‹ Previous")}
            </button>
            <button className="btn sm ghost" disabled={i >= others.length - 1} onClick={() => setId(others[i + 1].id)}>
              {tr("Next ›")}
            </button>
          </div>
          <div className="row">
            {p.founder ? (
              <button
                className="btn sm"
                onClick={() => {
                  setId(null);
                  go("life");
                }}
              >
                {tr("Your life")}
              </button>
            ) : (
              <button
                className="btn sm"
                onClick={() => {
                  setId(null);
                  go("team");
                }}
              >
                {tr("Manage on Team")}
              </button>
            )}
            <button className="btn sm primary" onClick={() => setId(null)}>
              {tr("Close")}
            </button>
          </div>
        </div>
      </div>
    </Backdrop>
  );
}

const HOW: Record<string, string> = perLang(() => ({
  resigned: tr("Resigned"),
  poached: tr("Hired away"),
  "let go": tr("Let go"),
  probation: tr("Let go on probation"),
  "contract ended": tr("Contract ended"),
  sold: tr("Went with a company you sold"),
}));
/** A former employee's record, as it was on their last day: read-only. */
export function FormerCard({ s, e }: { s: GameState; e: ExitRec }) {
  const p = e.snap;
  const yrs = e.days / 365;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="phead">
        {p ? <Av p={p} xl /> : null}
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <h2>
            {p ? <Flag cc={p.cc} /> : null} {tx(e.name)}
          </h2>
          <div className="mute">{tr("{{v0}} · former employee", { v0: p ? titleOf(p) : e.role })}</div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Pill k={e.kind === "resigned" || e.kind === "poached" ? "warn" : "bad"}>
              {HOW[e.kind]}
              {e.to ? ` to ${e.to}` : ""}
            </Pill>
            <Pill>
              {shortDate(s, e.d)} {year(s, e.d)}
            </Pill>
            <Pill>
              {tr("stayed {{t}}", {
                t: yrs >= 1 ? tr("{{v0}} years", { v0: yrs.toFixed(1) }) : tr("{{v0}} months", { v0: Math.round(e.days / 30) }),
              })}
            </Pill>
            {e.regret ? <Pill k="warn">{tr("a top performer")}</Pill> : null}
            {e.replaced ? <Pill k="good">{tr("replaced")}</Pill> : null}
          </div>
        </div>
      </div>
      {p && <AcquisitionNote s={s} p={p} />}
      {e.back ? (
        <div className="alert tip">
          <div>
            <b>{tr("Came back on {{v0}} {{v1}}", { v0: shortDate(s, e.back), v1: year(s, e.back) })}</b>
          </div>
        </div>
      ) : canReturn(s, e) ? (
        <div className="row between small" style={{ gap: 8 }}>
          <span className="mute">
            {s.inbound.some((a) => a.back === `${e.id}@${e.d}`)
              ? tr("Their application to come back is in Team → Hiring.")
              : e.asked != null && s.day - e.asked < 180
                ? tr("You asked {{v0}} month(s) ago: wait six months to ask again.", {
                    v0: Math.max(1, Math.round((s.day - e.asked) / 30)),
                  })
                : tr("Would they come back? {{v0}}: they left {{v1}}, {{v2}} months ago.", {
                    v0: askBackP(s, e) > 0.3 ? "Good chance" : askBackP(s, e) > 0.12 ? "Maybe" : "Unlikely",
                    v1: e.kind === "let go" ? "because you let them go" : `with morale ${e.morale}`,
                    v2: Math.round((s.day - e.d) / 30),
                  })}
          </span>
          {!(e.asked != null && s.day - e.asked < 180) && !s.inbound.some((a) => a.back === `${e.id}@${e.d}`) && (
            <button className="btn sm primary" onClick={() => dispatch({ t: "askBack", id: e.id })}>
              {tr("Ask them back")}
            </button>
          )}
        </div>
      ) : null}
      {e.reasons?.length ? (
        <section className="stack" style={{ gap: 4 }}>
          <div className="eyebrow">{tr("Exit interview{{v0}}", { v0: e.hr ? tr(" (by {{v0}})", { v0: e.hr.split(" ")[0] }) : "" })}</div>
          {e.reasons.slice(0, 5).map((r) => (
            <div key={r.k} className="row between small">
              <span>{r.k}</span>
              <span className="num mute">{r.v}%</span>
            </div>
          ))}
        </section>
      ) : null}
      {p ? (
        <>
          <section className="stack" style={{ gap: 4 }}>
            <div className="eyebrow">{tr("Skills when they left")}</div>
            {SKILLS.map((k, i) => (
              <div key={k} className="skrow">
                <span>{k}</span>
                <Bar v={p.sk[i]} />
                <span className="num small">{Math.round(p.sk[i])}</span>
              </div>
            ))}
            {Object.keys(p.tp ?? {}).length ? (
              <div className="small mute">
                {Object.entries(p.tp)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 8)
                  .map(([t, v]) => tr("{{tool}}: {{stage}}", { tool: t, stage: techRank(v) }))
                  .join(" · ")}
              </div>
            ) : null}
          </section>
          <div className="facts">
            <div>
              <span>{tr("Morale at the end")}</span>
              <b>{e.morale}</b>
            </div>
            <div>
              <span>{tr("Pay vs market")}</span>
              <b>{Math.round(e.pay * 100)}%</b>
            </div>
            {(p as Person & { team?: string }).team ? (
              <div>
                <span>{tr("Team")}</span>
                <b>{(p as Person & { team?: string }).team}</b>
              </div>
            ) : null}
          </div>
          <Career s={s} p={p} end={e.d} />
        </>
      ) : (
        <p className="mute small">
          {tr("They left before the game kept full records of former employees: only the summary above is known.")}
        </p>
      )}
    </div>
  );
}

/** [#276] Where an employee joined through an acquisition or merger, on their card and career. */
function AcquisitionNote({ s, p }: { s: GameState; p: Person }) {
  const a = acquisitionSource(s, p);
  if (!a) return null;
  const text = a.name
    ? tr("Joined your company as part of the {{target}} acquisition", { target: tx(a.name) })
    : tr("Joined your company through an acquisition");
  return (
    <div className="alert tip small">
      <div>
        <b>{text}</b>{" "}
        <span className="mute">
          · {shortDate(s, a.day)} {year(s, a.day)}
        </span>
      </div>
    </div>
  );
}

export function PersonCard({ s, p }: { s: GameState; p: Person }) {
  const t = teamOf(s, p.id),
    perf = perfOf(s, p),
    bar = !p.founder && hasNextLevel(p) ? barFor(p, p.level + 1) : null;
  const techs = Object.keys({ ...Object.fromEntries(p.techs.map((x) => [x, 1])), ...p.tp })
    .map((k) => [k, techLevel(p, k)] as [string, number])
    .filter((x) => x[1] > 0)
    .sort((a, b) => b[1] - a[1]);
  const g = p.gear,
    rec = Object.entries(p.rec)
      .filter(([, v]) => v > 0.5)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  const histDays = p.hist.slice(-52);
  // [#141] the chart draws the four strongest skills the history has; their bars wear the same colour as their lines
  const plotted =
    histDays.length > 2
      ? skillsOf(p)
          .map((x) => ({ ...x, name: x.l, i: x.hist, c: "" }))
          .filter((x) => histDays.every((h) => h.length > x.i))
          .sort((a, b) => b.v - a.v)
          .slice(0, 4)
          .sort((a, b) => a.i - b.i)
          .map((x, j) => ({ ...x, c: `var(--s${j + 1})` }))
      : [];
  const home = HOMES.find((h) => h.id === s.home.id),
    car = s.car && carById(s.car.id);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="phead">
        <Av p={p} xl shirt={t?.color} />
        <div className="stack" style={{ gap: 4, minWidth: 0 }}>
          <h2>
            <Flag cc={p.cc} /> {p.founder ? tr("You") : p.name}
          </h2>
          <div className="mute">
            {titleOf(p)}
            {t ? ` · ${teamLabel(t)}` : leaderPlace(s, p) ? ` · ${leaderPlace(s, p)}` : tr(" · no team")}
            {p.track === "mgr" ? tr(" · management track") : ""}
          </div>
          {!p.founder && (
            <div className="row small" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
              <span className="mute">{tr("Contract")}:</span>
              <b>{clauseText(p.clauses ?? NO_CLAUSES)}</b>
              <Pill k={clausesMatch(p, template(s)) ? "good" : "warn"}>
                {clausesMatch(p, template(s)) ? tr("Current") : tr("Needs update")}
              </Pill>
              {!p.notice && !clausesMatch(p, template(s)) && (
                <button type="button" className="btn sm" onClick={() => dispatch({ t: "updateClauses", id: p.id })}>
                  {tr("Update contract")}
                </button>
              )}
              {ncCost(s, p) ? (
                <span className="tiny mute">{tr("leaving costs {{v0}} in non-compete pay", { v0: fmt$(ncCost(s, p)) })}</span>
              ) : null}
            </div>
          )}
          <div className="row" style={{ gap: 6 }}>
            <Pill>{statusOf(s, p)}</Pill>
            <Pill k="info">{p.trait}</Pill>
            {p.notice != null && (
              <>
                <Pill k="bad">{tr("Leaving in {{v0}} days", { v0: Math.max(0, p.notice - s.day) })}</Pill>
                {p.replacing ? (
                  <Pill>{tr("Replacement posted")}</Pill>
                ) : (
                  <button
                    className="btn sm"
                    onClick={() => {
                      const e = toReplace(s).find((x) => x.id === p.id);
                      if (e) {
                        replaceExit(e);
                        openDeep("team", { team: "hiring" });
                        window.dispatchEvent(new CustomEvent("sf:person", { detail: "" }));
                      }
                    }}
                  >
                    {tr("Replace {{v0}}", { v0: p.name.split(" ")[0] })}
                  </button>
                )}
              </>
            )}
            {!p.founder && eligible(p) && <Pill k="warn">{tr("Ready for {{v0}}", { v0: nextTitle(p) })}</Pill>}
            {p.internUntil != null && <Pill k="violet">{tr("Intern")}</Pill>}
          </div>
        </div>
      </div>
      <AcquisitionNote s={s} p={p} />
      {!p.founder && <Manage s={s} p={p} />}
      {p.founder && <MyWork s={s} p={p} />}
      {p.founder &&
        s.company &&
        (() => {
          const t = teamOf(s, p.id),
            n = t?.members.length ?? 0;
          return (
            <div className="card stack" style={{ gap: 6 }}>
              <div className="row between">
                <b>{tr("Lead your team{{v0}}", { v0: t ? `: ${teamLabel(t)}` : "" })}</b>
                <button
                  className={"btn sm" + (p.leads ? "" : " primary")}
                  disabled={!p.leads && n < 3}
                  onClick={() => dispatch({ t: "founderLead", v: !p.leads })}
                >
                  {p.leads ? tr("Stop leading") : tr("Lead it")}
                </button>
              </div>
              <span className="small mute">
                {p.leads
                  ? tr(
                      "You spend 30% of your time leading: the team loses less to coordination and everyone on it gets a morale boost, growing with your leadership (now {{v0}}). The rest of your time stays hands-on.",
                      { v0: Math.round(p.lead) },
                    )
                  : n < 3
                    ? tr("Once your team has 3 or more people you can lead it yourself: 30% of your time on leading, 70% still hands-on.")
                    : tr(
                        "Spend 30% of your time leading {{name}}: less coordination overhead, better morale, and your leadership (now {{v1}}) grows faster. You decide as always; delegation needs a hired lead.",
                        { name: t?.name, v1: Math.round(p.lead) },
                      )}
              </span>
            </div>
          );
        })()}
      {(p.role === "accountant" || p.role === "recruiter") && <BackOfficeCard s={s} d={p.role === "accountant" ? "finance" : "people"} />}
      <div className="facts">
        <div>
          <span>{tr("From")}</span>
          <b>
            <Flag cc={p.cc} /> {tx(CNAME[p.cc] ?? p.cc)}
          </b>
        </div>
        {!p.founder && (
          <div>
            <span>{tr("Sex")}</span>
            <b>{sexOf(p) === "f" ? tr("Woman") : tr("Man")}</b>
          </div>
        )}
        {(() => {
          const w = workPlace(s, p);
          return (
            <div>
              <span>{tr("Works from")}</span>
              <b>
                <Flag cc={w.cc} /> {tx(w.l)}
              </b>
            </div>
          );
        })()}
        <div>
          <span>{p.founder ? tr("Founded") : tr("Joined")}</span>
          <b>{p.founder ? (s.company ? s.company.founded : tr("Not yet")) : shortDate(s, p.hired) + " " + year(s, p.hired)}</b>
        </div>
        <div>
          <span>{p.founder ? tr("Going for") : tr("With you")}</span>
          <b>{tenure(s.day - (p.founder ? 0 : p.hired))}</b>
        </div>
        <div>
          <span>{p.founder ? tr("You pay yourself") : tr("Salary")}</span>
          <b>{tr("{{v0}}/mo", { v0: fmt$(p.salary) })}</b>
        </div>
        <div>
          <span>{tr("Morale")}</span>
          <b className={p.morale < 45 ? "bad" : p.morale >= 70 ? "good" : ""}>{Math.round(p.morale)}%</b>
        </div>
        <div>
          <span>{tr("Fatigue")}</span>
          <b className={p.fatigue > 70 ? "bad" : ""}>{Math.round(p.fatigue)}%</b>
        </div>
        <div>
          <span>{tr("Leadership")}</span>
          <b>{Math.round(p.lead)}</b>
        </div>
        <div>
          <span>{tr("Support")}</span>
          <b>{Math.round(p.care ?? 0)}</b>
        </div>
        <div>
          <span>{tr("Holidays left")}</span>
          <b>{tr("{{v0}} of {{v1}} days", { v0: vacLeft(p, s), v1: vacAllow(s, p) })}</b>
        </div>
      </div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <section className="stack" style={{ gap: 8 }}>
          <div className="eyebrow">{tr("Skills · learns ×{{v0}}", { v0: learnSpeed(s, p).toFixed(2) })}</div>
          <SkillRows p={p} color={(k) => (plotted.length ? (plotted.find((x) => x.k === k)?.c ?? "var(--mute)") : undefined)} />
          {histDays.length > 2 && (
            <Chart
              h={80}
              series={plotted.map((x) => ({ v: histDays.map((h) => h[x.i] * x.scale), c: x.c, name: x.name }))}
              fmt={(v) => String(Math.round(v))}
            />
          )}
          {bar && (
            <p className="small mute">
              {tr("Next:")} <b>{nextTitle(p)}</b>{" "}
              {tr("needs {{k}} {{need}} (now {{v2}}{{v3}}).{{v4}}", {
                k: bar.k,
                need: bar.need,
                v2: Math.round(bar.v),
                v3: bar.mix ? ` = ${bar.mix}` : "",
                v4: perf ? tr(" Output in the top {{v0}}% of {{peers}} peers.", { v0: 100 - perf.pct, peers: perf.peers }) : "",
              })}
            </p>
          )}
        </section>
        <section className="stack" style={{ gap: 8 }}>
          <div className="eyebrow">{tr("Languages & tools")}</div>
          {techs.length ? (
            <div className="techs">
              {techs.map(([k, v]) => (
                <div
                  key={k}
                  className={"tech" + (v >= 80 ? " exp" : "")}
                  title={p.tp[k] == null ? tr("Transfers from a language they know") : tr("Rises with practice on real work")}
                >
                  <div className="row">
                    <b>{k}</b>
                    <span className="num small">{Math.round(v)}</span>
                  </div>
                  <Bar v={v} c={v >= 80 ? "var(--acc)" : "var(--cyan)"} />
                  <small>{p.tp[k] == null ? tr("via base language") : techRank(v)}</small>
                </div>
              ))}
            </div>
          ) : (
            <span className="mute small">{tr("None yet.")}</span>
          )}
          <div className="eyebrow" style={{ marginTop: 6 }}>
            {tr("Today")}
          </div>
          {p.activities.length ? (
            p.activities.slice(0, 4).map((a, i) => (
              <div key={i} className="row small" style={{ gap: 8 }}>
                <span className="num dim" style={{ width: 36 }}>
                  {Math.round(a.share * 100)}%
                </span>
                <span className={a.target ? "" : "warn"}>{activityLabel(a)}</span>
              </div>
            ))
          ) : (
            <span className="mute small">{statusOf(s, p)}</span>
          )}
        </section>
      </div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <section className="stack" style={{ gap: 6 }}>
          <div className="eyebrow">{tr("Equipment · output ×{{v0}}", { v0: gearOutput(s, p).toFixed(2) })}</div>
          {[
            [tr("Computer"), g.pc],
            [tr("Screen"), g.mon],
            [tr("Desk"), g.desk],
            [tr("Chair"), g.chair],
          ].map(([l, id]) => {
            const x = gearById(id);
            return (
              <div key={l} className="row between small">
                <span className="mute">{l}</span>
                <span>
                  {x ? `${x.brand} ${tx(x.name)}` : id}
                  {l === "Screen" && g.monN > 1 ? ` ×${g.monN}` : ""}
                </span>
              </div>
            );
          })}
        </section>
        <section className="stack" style={{ gap: 6 }}>
          {p.founder ? (
            <>
              <div className="eyebrow">{tr("Your life")}</div>
              <div className="row between small">
                <span className="mute">{tr("Bank account")}</span>
                <span className="num">{fmt$(s.savings)}</span>
              </div>
              <div className="row between small">
                <span className="mute">{tr("Every month")}</span>
                <span className={"num " + (income(s) - outgoings(s) >= 0 ? "good" : "bad")}>{fmt$(income(s) - outgoings(s))}</span>
              </div>
              <div className="row between small">
                <span className="mute">{tr("Home")}</span>
                <span>
                  {tx(home?.l)}
                  {s.home.own ? tr(" (owned)") : ""}
                </span>
              </div>
              <div className="row between small">
                <span className="mute">{tr("Car")}</span>
                <span>{car ? `${car.brand} ${tx(car.name)}` : tr("Metro")}</span>
              </div>
              {s.employment && (
                <div className="row between small">
                  <span className="mute">{tr("Day job")}</span>
                  <span>{tr("{{client}}, {{v1}}/mo", { client: s.employment.client, v1: fmt$(s.employment.salary) })}</span>
                </div>
              )}
            </>
          ) : (
            <>
              <div className="eyebrow">{tr("Work record since {{v0}}", { v0: shortDate(s, p.recSince) })}</div>
              {rec.length ? (
                rec.map(([k, v]) => (
                  <div key={k} className="row between small">
                    <span className="mute">{tr(k)}</span>
                    <span className="num">{v >= 10 ? Math.round(v) : v.toFixed(1)}</span>
                  </div>
                ))
              ) : (
                <span className="mute small">{tr("Too early to tell.")}</span>
              )}
              <div className="row between small">
                <span className="mute">{tr("Risk of leaving this year")}</span>
                <span className="num">{Math.round(100 * (1 - Math.pow(1 - quitHazard(s, p), 12)))}%</span>
              </div>
            </>
          )}
        </section>
      </div>
      <MoralePanel s={s} p={p} />
      <Career s={s} p={p} />
      <span className="dim tiny">
        {tr("{{v0}} Skills grow with the work they do; languages and tools grow when they use them on real tasks.", {
          v0: core(p) >= 80 ? tr("One of the best in the field.") : "",
        })}
      </span>
    </div>
  );
}

/** Salary, promotion, management track and letting go: everything you decide about one person. */
/** Your own card: how you work and where (the Manage section is for employees). */
function MyWork({ s, p }: { s: GameState; p: Person }) {
  if (!s.company) return null;
  const home = homeCity(s),
    near = s.offices.filter((o) => o.city === home);
  return (
    <section className="card stack" style={{ gap: 10, background: "var(--panel2)" }}>
      <div className="eyebrow">{tr("How you work")}</div>
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("You work")}</span>{" "}
          {
            { onsite: tr("on-site, a desk of your own"), hybrid: tr("hybrid, a shared desk"), remote: tr("remote, from home") }[
              p.mode ?? "onsite"
            ]
          }
          {p.mode !== "remote" && s.offices.find((o) => o.id === p.office) ? ` at ${s.offices.find((o) => o.id === p.office)!.name}` : ""}
        </span>
        <div className="seg" role="group" aria-label={tr("How you work")}>
          {(["onsite", "hybrid", "remote"] as const).map((m) => (
            <button
              key={m}
              aria-pressed={(p.mode ?? "onsite") === m}
              disabled={m !== "remote" && !near.length && s.offices.length > 0}
              onClick={() => dispatch({ t: "workMode", id: p.id, mode: m })}
            >
              {{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[m]}
            </button>
          ))}
        </div>
      </div>
      {near.length > 1 && (
        <label className="row small" style={{ gap: 8 }}>
          <span className="mute">{tr("Office")}</span>
          <select
            value={p.office ?? ""}
            onChange={(e) => dispatch({ t: "assignOffice", person: p.id, office: e.target.value })}
            style={{ width: "auto" }}
          >
            {near.map((o) => (
              <option key={o.id} value={o.id}>
                {tx(officeName(o))}
              </option>
            ))}
          </select>
        </label>
      )}
      {s.offices.length > 0 && !near.length && (
        <span className="small warn">
          {tr(
            "You live in {{l}} and none of your offices is there: to come in, open an office there (Company → Offices) or move to a city with one (Personal → Home).",
            { l: cityById(home).l },
          )}
        </span>
      )}
    </section>
  );
}
function Manage({ s, p }: { s: GameState; p: Person }) {
  const [armed, setArmed] = useState(false),
    [offer, setOffer] = useState<number | null>(null);
  const of = s.offices.find((x) => x.id === p.office) ?? s.offices.find((x) => x.id === s.hq),
    where = p.mode === "remote" ? tx(CNAME[p.cc] ?? p.cc) : of ? cityById(of.city).l : tr("Spain");
  const mkt = localMarket(s, p),
    gap = p.salary / Math.max(1, mkt) - 1;
  const next = p.internUntil == null && hasNextLevel(p) ? barFor(p, p.level + 1) : null,
    sev = severanceOf(s, p),
    prob = onProbation(s, p);
  return (
    <section className="card stack" style={{ gap: 10, background: "var(--panel2)" }}>
      <div className="eyebrow">{tr("Manage {{v0}}", { v0: p.name.split(" ")[0] })}</div>
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Salary")}</span> <b className="num">{tr("{{v0}}/mo", { v0: fmt$(p.salary) })}</b>{" "}
          <span className={gap < -0.08 ? "warn" : gap > 0.1 ? "good" : "mute"}>
            {tr("· market for {{v0}} in {{where}} ≈ {{v2}}{{v3}}", {
              v0: titleOf(p),
              where,
              v2: fmt$(mkt),
              v3:
                gap < -0.08
                  ? tr(" ({{v0}}% under: a flight risk)", { v0: Math.round(-gap * 100) })
                  : gap > 0.1
                    ? tr(" ({{v0}}% over)", { v0: Math.round(gap * 100) })
                    : "",
            })}
          </span>
        </span>
        <div className="row" style={{ gap: 4 }}>
          {[5, 10, 15].map((v) => (
            <RaiseButton key={v} id={p.id} pct={v} salary={p.salary} label={tr("Raise {{v}}%", { v })} />
          ))}
        </div>
      </div>
      <Grow s={s} p={p} />
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Works")}</span>{" "}
          {
            { onsite: tr("on-site, a desk of their own"), hybrid: tr("hybrid, shares a desk"), remote: tr("remote, no desk") }[
              p.mode ?? "onsite"
            ]
          }
        </span>
        <div className="seg" role="group" aria-label={tr("How they work")}>
          {(["onsite", "hybrid", "remote"] as const).map((m) => (
            <button key={m} aria-pressed={(p.mode ?? "onsite") === m} onClick={() => dispatch({ t: "workMode", id: p.id, mode: m })}>
              {{ onsite: "On-site", hybrid: "Hybrid", remote: "Remote" }[m]}
            </button>
          ))}
        </div>
      </div>
      <Relocate s={s} p={p} />
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Promotion")}</span>{" "}
          {p.internUntil != null ? (
            tr("interns get an offer at the end of the internship")
          ) : !next ? (
            tr("at the top of the ladder")
          ) : eligible(p) ? (
            <>
              <b className="good">{tr("ready for {{v0}}", { v0: nextTitle(p) })}</b>
              {p.readySince == null && nextRound(s) !== "now" ? (
                <span className="dim"> {tr("· next promotion round: {{v0}}", { v0: nextRound(s) })}</span>
              ) : null}
            </>
          ) : (
            <>
              {tr("{{v0}} needs {{k}} {{need}} (now {{v3}})", { v0: nextTitle(p), k: next.k, need: next.need, v3: Math.round(next.v) })}
              {next.mix && <span className="dim tiny"> · {next.mix}</span>}
            </>
          )}
        </span>
        <div className="row" style={{ gap: 4 }}>
          {next && (
            <button
              className="btn sm primary"
              disabled={!eligible(p)}
              title={eligible(p) ? promoCase(s, p) : tr("Not ready yet: promoting too early hurts their output and the team's trust")}
              onClick={() => {
                setOffer(promoWant(s, p));
              }}
            >
              {tr("Promote to {{v0}}…", { v0: nextTitle(p) })}
            </button>
          )}
          {p.track === "ic" && p.internUntil == null && (
            <button
              className="btn sm"
              disabled={!canLeadTrack(p)}
              title={
                canLeadTrack(p)
                  ? tr("Moves them to the management track: Team Lead, then Manager, then Director or C-level")
                  : tr(
                      "Team Lead needs Senior level (now {{v0}}) and leadership {{v1}} (now {{v2}}). Leadership grows with seniority, mentoring and leading.",
                      { v0: LV[p.level], v1: LEAD_MIN[3], v2: Math.round(p.lead) },
                    )
              }
              onClick={() => dispatch({ t: "toManagement", id: p.id })}
            >
              {tr("Make Team Lead{{v0}}", {
                v0: canLeadTrack(p) ? "" : tr(" · needs {{v0}}", { v0: p.level < 2 ? tr("Senior") : `leadership ${LEAD_MIN[3]}` }),
              })}
            </button>
          )}
        </div>
      </div>
      {offer != null &&
        eligible(p) &&
        (() => {
          const want = promoWant(s, p),
            nm = localMarket(s, p, Math.min(maxLevel(p), p.level + 1)),
            pa = promoAcceptP(s, p, offer),
            pct = Math.round((offer / p.salary - 1) * 100);
          return (
            <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
              <div className="row between small">
                <span>
                  {tr("Offer as")} <b>{nextTitle(p)}</b>: <b className="num">{tr("{{v0}}/mo", { v0: fmt$(offer) })}</b>{" "}
                  <span className="mute">
                    {tr("(+{{pct}}% · market ≈ {{v1}}{{v2}})", {
                      pct,
                      v1: fmt$(nm),
                      v2: p.counter ? tr(" · they asked for {{v0}}", { v0: fmt$(p.counter) }) : "",
                    })}
                  </span>
                </span>
                <span className={pa >= 0.75 ? "good" : pa >= 0.45 ? "warn" : "bad"}>
                  {tr("{{v0}}% they accept", { v0: Math.round(pa * 100) })}
                </span>
              </div>
              <input
                type="range"
                min={p.salary}
                max={Math.max(p.salary * 1.5, nm * 1.1)}
                step={50}
                value={offer}
                onChange={(e) => setOffer(+e.target.value)}
                aria-label={tr("Salary with the promotion")}
              />
              <div className="row" style={{ gap: 6 }}>
                <button className="btn sm ghost" onClick={() => setOffer(p.salary)}>
                  {tr("Same pay")}
                </button>
                <button className="btn sm ghost" onClick={() => setOffer(Math.round((p.salary * 1.05) / 50) * 50)}>
                  +5%
                </button>
                <button className="btn sm ghost" onClick={() => setOffer(want)}>
                  {tr("What they expect")}
                </button>
                <span className="spacer" />
                <button className="btn sm ghost" onClick={() => setOffer(null)}>
                  {tr("Cancel")}
                </button>
                <button
                  className="btn sm primary"
                  onClick={() => {
                    dispatch({ t: "promote", id: p.id, salary: offer });
                    setOffer(null);
                  }}
                >
                  {tr("Offer the promotion")}
                </button>
              </div>
              <span className="dim tiny">
                {tr(
                  "Below what they expect, they may turn it down and name a number; accepted, a smaller raise lifts morale less. Pay far under the market makes them likelier to leave.",
                )}
              </span>
            </div>
          );
        })()}
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span className="mute">
          {prob ? (
            tr("On probation: no severance, no notice.")
          ) : (
            <span title={severanceInfo(s, p).parts.join("\n")}>
              {tr("Letting them go costs {{v0}} under {{law}}{{v2}}.", {
                v0: fmt$(sev),
                law: tx(severanceInfo(s, p).law),
                v2: severanceInfo(s, p).parts.length
                  ? ` (${severanceInfo(s, p)
                      .parts.map((x) => x.split(":")[0].toLowerCase())
                      .join(" + ")})`
                  : "",
              })}
            </span>
          )}{" "}
          {tr("The team's morale dips.")}
        </span>
        <button
          className={"btn sm" + (armed ? " primary" : " ghost")}
          onClick={() => {
            if (armed) {
              dispatch({ t: "letGo", id: p.id });
              setArmed(false);
            } else setArmed(true);
          }}
        >
          {armed ? tr("Confirm: let {{v0}} go{{v1}}", { v0: p.name.split(" ")[0], v1: sev ? ` · ${fmt$(sev)}` : "" }) : tr("Let go…")}
        </button>
      </div>
    </section>
  );
}

/** [M74] Mentoring and training. */
function Grow({ s, p }: { s: GameState; p: Person }) {
  const [tool, setTool] = useState("");
  const [sk, setSk] = useState(() => {
    const r = craft(p);
    return Math.max(0, ["Programming", "Design", "Operations", "Sales", "Customer service"].indexOf(r.k.split(" & ")[0]));
  });
  const mine = craft(p).v,
    mentor = s.people.find((x) => x.id === p.mentor),
    mentees = s.people.filter((x) => x.mentor === p.id);
  const can = s.people.filter(
    (m) => m !== p && craft(m).v >= mine + 15 && s.people.filter((x) => x.mentor === m.id && x !== p).length < MAX_MENTEES,
  );
  const t = p.training && s.day <= p.training.until ? p.training : null,
    yr = year(s);
  const cost = (k: keyof typeof TRAINING) => Math.round((TRAINING[k].cost * (1 + Math.max(0, yr - 1998) * 0.02)) / 50) * 50;
  const skName = [tr("Programming"), tr("Design"), tr("Operations"), tr("Sales"), tr("Customer service")];
  return (
    <>
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Mentor")}</span>{" "}
          {mentor ? <b>{mentor.founder ? tr("You") : firstName(mentor)}</b> : p.founder ? "—" : tr("nobody")}
          {mentees.length ? (
            <span className="mute">
              {" "}
              {tr("· mentors")} {mentees.map((m) => firstName(m)).join(", ")}
            </span>
          ) : null}
          {mentor ? <span className="good"> {tr("· learns 60% faster")}</span> : null}
        </span>
        {!p.founder && (
          <select
            aria-label={tr("Choose a mentor")}
            value={p.mentor ?? ""}
            onChange={(e) => dispatch({ t: "mentor", id: p.id, mentor: e.target.value })}
            style={{ width: "auto" }}
          >
            <option value="">{can.length || mentor ? tr("No mentor") : tr("Nobody is far enough ahead")}</option>
            {[...(mentor && !can.includes(mentor) ? [mentor] : []), ...can].map((m) => (
              <option key={m.id} value={m.id}>
                {tr("{{v0}} · {{k}} {{v2}} · gives 10% of their time", {
                  v0: m.founder ? tr("You") : m.name,
                  k: craft(m).k,
                  v2: Math.round(craft(m).v),
                })}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="row between small" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Training")}</span>{" "}
          {t ? (
            <b>
              {tr("{{l}}: {{v1}}{{v2}} until {{v3}}", {
                l: TRAINING[t.kind].l,
                v1: t.tech ? tr("{{skill}} with {{tool}}", { skill: skName[t.sk], tool: t.tech }) : skName[t.sk],
                v2: t.kind !== "books" ? (s.day < t.from ? tr(", from {{v0}}", { v0: shortDate(s, t.from) }) : tr(", away now")) : "",
                v3: shortDate(s, t.until),
              })}
            </b>
          ) : (
            "none"
          )}
        </span>
        {!t && (
          <div className="row" style={{ gap: 4, flexWrap: "wrap" }}>
            <select aria-label={tr("Skill to train")} value={sk} onChange={(e) => setSk(+e.target.value)} style={{ width: "auto" }}>
              {skName.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </select>
            <button
              className="btn sm"
              title={tr("25% faster learning for 30 days, no time off")}
              onClick={() => dispatch({ t: "train", id: p.id, kind: "books", sk })}
            >
              {yr >= 2012 ? tr("Online course") : tr("Books")} · {fmt$(cost("books"))}
            </button>
            <select
              aria-label={tr("Tool for course or conference")}
              value={tool}
              onChange={(e) => setTool(e.target.value)}
              style={{ width: "auto" }}
            >
              <option value="">{tr("No specific tool")}</option>
              <ToolOptions role={p.role} yr={yr} />
            </select>
            <button
              className="btn sm"
              title={tr("{{away}} working days away, practising {{v1}} at 4× the usual pace; starts in a week", {
                away: TRAINING.course.away,
                v1: skName[sk],
              })}
              onClick={() => dispatch({ t: "train", id: p.id, kind: "course", sk, tech: tool || undefined })}
            >
              {tr("Course · 5 days · {{v0}}", { v0: fmt$(cost("course")) })}
            </button>
            <button
              className="btn sm"
              title={tr("{{away}} working days away, {{v1}} at 2.5× pace, morale +8; starts in a week", {
                away: TRAINING.conf.away,
                v1: skName[sk],
              })}
              onClick={() => dispatch({ t: "train", id: p.id, kind: "conf", sk, tech: tool || undefined })}
            >
              {tr("Conference · 3 days · {{v0}}", { v0: fmt$(cost("conf")) })}
            </button>
          </div>
        )}
      </div>
    </>
  );
}

const EV_ICON: Record<string, string> = {
  join: "●",
  pay: "€",
  promo: "▲",
  mgr: "▲",
  no: "✕",
  team: "⇄",
  office: "⌂",
  mode: "⌂",
  train: "✎",
  mentor: "✎",
  intern: "▲",
  notice: "!",
  stay: "€",
  star: "★",
  seat: "◆",
};
/** Someone's career with you: pay over time against the market, and every raise, promotion and move. */
export function Career({ s, p, end }: { s: GameState; p: Person; end?: number }) {
  const today = end ?? s.day,
    gone = end != null;
  const [all, setAll] = useState(false);
  const log = p.log ?? [],
    start = p.founder ? 0 : p.hired;
  const first = log.find((e) => e.was != null)?.was ?? log[0]?.sal ?? p.salary;
  const promos = log.filter((e) => e.k === "promo" || e.k === "mgr").length;
  const salAt = (d: number) => {
    let v = first;
    for (const e of log) if (e.d <= d) v = e.sal;
    return d >= today ? p.salary : v;
  };
  const lvlAt = (d: number) =>
    p.level - log.filter((e) => (e.k === "promo" || (e.k === "mgr" && e.was != null && e.sal > e.was)) && e.d > d).length;
  const span = today - start,
    stepD = Math.max(7, Math.ceil(span / 120)),
    days: number[] = [];
  for (let d = start; d < today; d += stepD) days.push(d);
  days.push(today);
  const rows = [...log].reverse(),
    shown = all ? rows : rows.slice(0, 8);
  const ch = first > 0 ? p.salary / first - 1 : null;
  return (
    <section className="stack" style={{ gap: 8 }}>
      <div className="eyebrow">
        {tr("Career {{v0}}", { v0: p.founder ? "" : gone ? tr("with you (until they left)") : tr("with you") })}
      </div>
      <div className="facts">
        <div>
          <span>{tr("Started at")}</span>
          <b>{tr("{{v0}}/mo", { v0: fmt$(first) })}</b>
        </div>
        <div>
          <span>{gone ? tr("Last salary") : tr("Now")}</span>
          <b>
            {tr("{{v0}}/mo", { v0: fmt$(p.salary) })}
            {ch != null && Math.abs(ch) >= 0.005 ? (
              <span className={ch > 0 ? "good" : "bad"}>
                {" "}
                {ch > 0 ? "+" : "−"}
                {Math.round(Math.abs(ch) * 100)}%
              </span>
            ) : null}
          </b>
        </div>
        {!p.founder && !gone && (
          <div>
            <span>{tr("Market for {{v0}}", { v0: titleOf(p).split(" ")[0] })}</span>
            <b>{tr("{{v0}}/mo", { v0: fmt$(localMarket(s, p)) })}</b>
          </div>
        )}
        <div>
          <span>{tr("Promotions")}</span>
          <b>{promos}</b>
        </div>
        <div>
          <span>{tr("Paid so far")}</span>
          <b>{fmt$(p.paid ?? 0)}</b>
        </div>
      </div>
      {days.length > 2 && (
        <Chart
          h={90}
          series={[
            { v: days.map(salAt), c: "var(--acc)", name: tr("Salary") },
            ...(p.founder
              ? []
              : [
                  {
                    v: days.map((d) => localMarket(s, p, Math.max(0, lvlAt(d)), d)),
                    c: "var(--mute)",
                    name: tr("Market pay for their level"),
                    dash: true,
                  },
                ]),
          ]}
          fmt={(v) => fmt$(v)}
          lo={
            Math.floor(
              (Math.min(...days.map(salAt), ...(p.founder ? [] : days.map((d) => localMarket(s, p, Math.max(0, lvlAt(d)), d)))) * 0.8) /
                100,
            ) * 100
          }
          xl={(i) => `${shortDate(s, days[i])} ${year(s, days[i])}`}
        />
      )}
      <div className="stack" style={{ gap: 4 }}>
        {shown.map((e, i) => (
          <div key={i} className="row small" style={{ gap: 8, alignItems: "baseline" }}>
            <span className="num dim" style={{ width: 92, flex: "none" }}>
              {shortDate(s, e.d)} {year(s, e.d)}
            </span>
            <span
              className={
                e.k === "promo" || e.k === "mgr" || e.k === "intern" || e.k === "seat"
                  ? "good"
                  : e.k === "no" || e.k === "notice"
                    ? "warn"
                    : "dim"
              }
              style={{ width: 14, flex: "none" }}
            >
              {EV_ICON[e.k]}
            </span>
            <span style={{ flex: 1 }}>{tx(e.t)}</span>
            {e.was != null && (
              <span className="num">
                {fmt$(e.was)} → <b>{fmt$(e.sal)}</b>
                {e.was > 0 && <span className={e.sal > e.was ? "good" : "bad"}> {pctCh(e.sal, e.was)}</span>}
              </span>
            )}
          </div>
        ))}
        {(all || rows.length <= 8) && (
          <div className="row small" style={{ gap: 8, alignItems: "baseline" }}>
            <span className="num dim" style={{ width: 92, flex: "none" }}>
              {p.founder ? "" : `${shortDate(s, p.hired)} ${year(s, p.hired)}`}
            </span>
            <span className="good" style={{ width: 14, flex: "none" }}>
              ●
            </span>
            <span style={{ flex: 1 }}>
              {p.founder ? tr("Founder") : tr("Joined as {{v0}} at {{v1}}/mo", { v0: joinedTitle(p), v1: fmt$(first) })}
            </span>
          </div>
        )}
        {(() => {
          const acq = acquisitionSource(s, p);
          if (!acq) return null;
          return (
            <div className="row small" style={{ gap: 8, alignItems: "baseline" }}>
              <span className="num dim" style={{ width: 92, flex: "none" }}>
                {shortDate(s, acq.day)} {year(s, acq.day)}
              </span>
              <span className="good" style={{ width: 14, flex: "none" }}>
                ◆
              </span>
              <span style={{ flex: 1 }}>
                {acq.name
                  ? tr("Joined your company as part of the {{target}} acquisition", { target: tx(acq.name) })
                  : tr("Joined your company through an acquisition")}
              </span>
            </div>
          );
        })()}
        {rows.length > 8 && (
          <button className="btn sm ghost" onClick={() => setAll(!all)}>
            {all ? tr("Show less") : tr("Show all {{length}}", { length: rows.length })}
          </button>
        )}
        {!log.length && (
          <span className="dim tiny">{tr("Raises, promotions, team and office moves and courses will show here as they happen.")}</span>
        )}
      </div>
    </section>
  );
}

/** Offer someone a move to an office in another city: new local salary, a relocation package, and they may say no. */
/** a pay change in %, with one decimal under 1% so a small cut never reads "−0%" */
const pctCh = (a: number, b: number) => {
  const v = Math.abs(a / b - 1) * 100;
  return `${a >= b ? "+" : "−"}${v < 1 ? v.toFixed(1) : Math.round(v)}%`;
};
function Relocate({ s, p }: { s: GameState; p: Person }) {
  // only offices you work in with a free desk for them: not ones let to a tenant, not full ones
  const need = deskNeed(p.mode === "remote" ? "onsite" : p.mode);
  const away = s.offices.filter((o) => needsMove(s, p, o.id)),
    targets = away.filter((o) => !o.sublet?.whole && roomIn(s, o) >= need - 1e-9),
    hidden = away.length - targets.length;
  const [oid, setOid] = useState(""),
    [sal, setSal] = useState(0);
  if (!away.length) return null;
  if (!targets.length)
    return (
      <p className="mute small">
        {tr("No office in another city has a free desk for {{v0}}: {{v1}} full or let to a tenant.", {
          v0: p.name.split(" ")[0],
          v1: hidden === 1 ? tr("the other one is") : tr("all {{hidden}} are", { hidden }),
        })}
      </p>
    );
  const o = s.offices.find((x) => x.id === oid),
    fair = o ? fairOffer(s, p, o.id) : 0,
    offer = sal || fair;
  const P = o ? relocP(s, p, o.id, offer) : 0,
    cost = o ? relocCost(s, p, o.id, offer) : 0,
    there = o ? marketRole(s, { city: o.city }, p.role, p.level, s.day, false, isManagement(p.track, p.level)) : 0,
    tie = o ? homeTie(s, p, o.city) : 0;
  const home = livesIn(s, p),
    c = P > 0.6 ? "var(--good)" : P > 0.35 ? "var(--warn)" : "var(--bad)";
  // [#18] a move abroad may need a work permit: the move happens when it's granted
  const dest = o ? cityById(o.city).cc : "",
    permit = o ? moveNeed(s, p, dest, offer) : null,
    waiting = permitFor(s, p.id);
  if (waiting)
    return (
      <p className="small warn">
        {tr("{{v0}} agreed to move and is waiting for a {{route}}: decision on {{date}}.", {
          v0: firstName(p),
          route: tr(waiting.routeName),
          date: shortDate(s, waiting.ready),
        })}
      </p>
    );
  return (
    <div className="stack small" style={{ gap: 6 }}>
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <span>
          <span className="mute">{tr("Lives in")}</span>{" "}
          {home ? (
            <>
              <Flag cc={cityById(home).cc} /> {tx(cityById(home).l)}
            </>
          ) : (
            <>
              <Flag cc={p.cc} /> {tx(CNAME[p.cc] ?? p.cc)}
            </>
          )}
        </span>
        <select
          aria-label={tr("Relocate to")}
          value={oid}
          onChange={(e) => {
            setOid(e.target.value);
            setSal(0);
          }}
          style={{ width: "auto" }}
        >
          <option value="">{tr("Relocate to…")}</option>
          {targets.map((t) => (
            <option key={t.id} value={t.id}>
              {tr("{{name}}, {{l}} · {{v2}} free", {
                name: officeName(t),
                l: cityById(t.city).l,
                v2: Math.max(0, Math.floor(roomIn(s, t))),
              })}
            </option>
          ))}
        </select>
        {hidden > 0 && (
          <span className="dim tiny" title={tr("Offices let to a tenant or with no free desk aren't listed")}>
            {tr("{{hidden}} full or let, not listed", { hidden })}
          </span>
        )}
      </div>
      {o && (
        <div className="gitem" style={{ display: "grid", gap: 6 }}>
          <div className="row between">
            <span>
              {tr("Market for their level in {{l}}:", { l: cityById(o.city).l })} <b className="num">{fmt$(there)}</b>{" "}
              <span className="dim">{tr("(where they are now: {{v0}})", { v0: fmt$(localMarket(s, p)) })}</span>
            </span>
            <span className="dim tiny">{tr("same position vs market: {{v0}}", { v0: fmt$(fair) })}</span>
          </div>
          <div className="row" style={{ gap: 8 }}>
            <label className="mute" htmlFor="relosal">
              {tr("New salary")}
            </label>
            <input
              id="relosal"
              type="number"
              step={50}
              value={offer}
              onChange={(e) => setSal(+e.target.value)}
              style={{ width: 100 }}
              aria-label={tr("Salary after the move")}
            />
            <span>
              <span className="pbar">
                <i style={{ width: `${P * 100}%`, background: c }} />
              </span>{" "}
              <b className="num" style={{ color: c }}>
                {Math.round(P * 100)}%
              </b>{" "}
              <span className="mute">{tr("they say yes")}</span>
            </span>
            <button
              className="btn sm primary"
              disabled={s.cash < cost}
              onClick={() => {
                const r = dispatch({ t: "relocate", id: p.id, office: o.id, salary: offer });
                void r;
                setOid("");
              }}
            >
              {tr("Offer the move · {{v0}}", { v0: fmt$(cost) })}
            </button>
          </div>
          {permit && (
            <span className="small warn">
              {permitLine(permit, CNAME[dest] ?? dest)} {tr("If they say yes, they move when it's granted.")}
            </span>
          )}
          {tie !== 0 && (
            <span className={"small " + (tie > 0 ? "good" : "warn")}>
              {tie > 0
                ? tr("Going home to {{v0}}: much easier to say yes.", { v0: CNAME[p.cc] ?? p.cc })
                : tr("Leaving {{v0}}, their own country: harder to say yes.", { v0: CNAME[p.cc] ?? p.cc })}
            </span>
          )}
          <span className="dim tiny">
            {tr(
              "The company pays a relocation package ({{v0}}: about a month's pay + moving{{v1}}). People weigh real pay (salary against the local market), how much richer the new place is, and their roots: family and years where they live. If they say no, they won't like being asked again soon.",
              { v0: fmt$(cost), v1: cityById(o.city).cc !== (home ? cityById(home).cc : p.cc) ? tr(" + papers abroad") : "" },
            )}
          </span>
        </div>
      )}
    </div>
  );
}

/** Why morale is what it is: the parts of its target, where it's heading, and its history. */
function MoralePanel({ s, p }: { s: GameState; p: Person }) {
  const parts = moraleParts(s, p),
    base = parts.find((x) => x.k === "Base"),
    rest = parts.filter((x) => x !== base).sort((a, b) => a.v - b.v);
  const target = moraleTarget(s, p),
    now = p.morale,
    recent = now - target;
  const mh = p.mh ?? [],
    max = Math.max(10, ...rest.map((x) => Math.abs(x.v)));
  return (
    <section className="stack" style={{ gap: 8 }}>
      <div className="eyebrow">{tr("Morale {{v0}} · heading to {{v1}}", { v0: Math.round(now), v1: Math.round(target) })}</div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="stack" style={{ gap: 4 }}>
          <div className="row between small">
            <span className="mute">{tr("Starting point")}</span>
            <b className="num">{Math.round(base?.v ?? 0)}</b>
          </div>
          {rest.map((x) => (
            <div key={x.k} className="row small" style={{ gap: 8 }} title={tx(x.tip)}>
              <span style={{ width: 150, flex: "none" }}>{tr(x.k)}</span>
              <div style={{ flex: 1, position: "relative", height: 12 }}>
                <i
                  style={{
                    position: "absolute",
                    top: 0,
                    bottom: 0,
                    left: x.v < 0 ? `${50 - (Math.abs(x.v) / max) * 50}%` : "50%",
                    width: `${(Math.abs(x.v) / max) * 50}%`,
                    background: x.v < 0 ? "var(--bad)" : "var(--good)",
                    borderRadius: 3,
                    opacity: 0.8,
                  }}
                />
                <i style={{ position: "absolute", left: "50%", top: -2, bottom: -2, width: 1, background: "var(--mute)" }} />
              </div>
              <b className={"num " + (x.v < 0 ? "bad" : "good")} style={{ width: 40, textAlign: "right" }}>
                {Math.abs(x.v) < 0.05 ? "±" : x.v > 0 ? "+" : "−"}
                {Math.abs(x.v) < 10 ? Math.abs(x.v).toFixed(1) : Math.round(Math.abs(x.v))}
              </b>
            </div>
          ))}
          <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}>
            <b>{tr("Where it's heading")}</b>
            <b className="num">{Math.round(target)}</b>
          </div>
          {Math.abs(recent) >= 2 && (
            <span className="tiny mute">
              {recent > 0
                ? tr(
                    "Now {{v0}} above that, from recent events (a raise, promotion, course or holiday); it drifts back by about 1% of the gap a day.",
                    { v0: Math.round(recent) },
                  )
                : tr(
                    "Now {{v0}} below that, from recent events (a refusal, a turned-down request or a colleague let go); it drifts back by about 1% of the gap a day.",
                    { v0: Math.round(-recent) },
                  )}
            </span>
          )}
        </div>
        <div>
          {mh.length > 2 ? (
            <Chart
              h={120}
              series={[
                { v: mh.map((x) => x[1]), c: "var(--acc)", name: tr("Morale") },
                { v: mh.map((x) => x[2]), c: "var(--mute)", name: tr("Heading to"), dash: true },
              ]}
              lo={0}
              hi={100}
              fmt={(v) => String(Math.round(v))}
              xl={(i) => `${shortDate(s, mh[i][0])} ${year(s, mh[i][0])}`}
            />
          ) : (
            <span className="dim small">{tr("The history fills in week by week.")}</span>
          )}
          <span className="dim tiny">
            {tr("Below 45 people slow down and start looking elsewhere; above 70 they're happy. Hover a line for how it's computed.")}
          </span>
        </div>
      </div>
    </section>
  );
}

/** "Welcome aboard": a pop-up the moment someone joins (your offer accepted, an applicant hired, or a manager's hire). */
export function HiredHost({ s }: { s: GameState }) {
  const known = useRef<{ game: string; ids: Set<string> } | null>(null),
    [queue, setQueue] = useState<string[]>([]);
  useEffect(() => {
    if (!known.current || known.current.game !== s.gameId) {
      known.current = { game: s.gameId, ids: new Set(s.people.map((p) => p.id)) };
      return;
    }
    const fresh = s.people.filter((p) => !known.current!.ids.has(p.id) && !p.founder && s.day - p.hired <= 2).map((p) => p.id);
    for (const p of s.people) known.current.ids.add(p.id);
    if (fresh.length) setQueue((q) => [...q, ...fresh]);
  });
  const p = s.people.find((x) => x.id === queue[0]);
  useEffect(() => {
    if (queue.length && !p) setQueue((q) => q.slice(1));
  }, [queue, p]);
  if (!p) return null;
  const t = teamOf(s, p.id),
    next = () => setQueue((q) => q.slice(1)),
    w = workPlace(s, p);
  return (
    <Backdrop close={next}>
      <div
        className="modal"
        style={{ maxWidth: 440, textAlign: "center" }}
        role="dialog"
        aria-label={tr("{{name}} joined", { name: p.name })}
      >
        <div className="eyebrow" style={{ color: "var(--good)" }}>
          {tr("✓ Offer accepted")}
        </div>
        <div style={{ display: "grid", placeItems: "center", margin: "10px 0" }}>
          <Av p={p} xl shirt={t?.color} />
        </div>
        <h2 style={{ margin: 0 }}>
          <Flag cc={p.cc} /> {tr("{{name}} joins {{company}}", { name: tx(p.name), company: s.company?.name ?? tr("your company") })}
        </h2>
        <p className="mute">
          {tr("{{v0}}{{v1}} · {{v2}}/month · works from {{l}}{{v4}}", {
            v0: titleOf(p),
            v1: t ? tr(" · {{name}} team", { name: teamLabel(t) }) : "",
            v2: fmt$(p.salary),
            l: w.l,
            v4: p.mode === "remote" ? tr(" (remote)") : p.mode === "hybrid" ? tr(" (hybrid)") : "",
          })}
        </p>
        <p className="small dim">
          {tr("{{trait}} · starts today{{v1}}", {
            trait: p.trait,
            v1: queue.length > 1 ? tr(" · {{v0}} more joined", { v0: queue.length - 1 }) : "",
          })}
        </p>
        <div className="row" style={{ justifyContent: "center", gap: 8 }}>
          <button className="btn primary" onClick={next}>
            {queue.length > 1 ? tr("Next") : tr("Great")}
          </button>
          <button
            className="btn"
            onClick={() => {
              next();
              dispatchEvent(new CustomEvent("sf:person", { detail: p.id }));
            }}
          >
            {tr("Open their card")}
          </button>
        </div>
      </div>
    </Backdrop>
  );
}
