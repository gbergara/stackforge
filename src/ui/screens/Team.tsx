import { say } from "../../i18n/messages";
import { SkillRows, skillsOf } from "../skills";
import { rolesIn } from "../../engine/data/people";
import { officeName } from "../../engine/offices";
import { teamLabel } from "../../engine/teamNames";
import { activityLabel } from "../../engine/activity";
import { PlaceSearch, countryLabel } from "../PlaceSearch";
import { SortableTable } from "../SortableTable";
import { tr, perLang, tx } from "../../i18n";
import { leaderPlace } from "../../engine/placement";
import { engOptions, ENG_L, type Eng } from "../../engine/employment";
const offCcOf = (s: GameState, office?: string) => {
  const of = s.offices.find((o) => o.id === office) ?? s.offices.find((o) => o.id === s.hq);
  return of ? cityById(of.city).cc : undefined;
};
/** Where a published job is: office, city and country; or remote / the country it hires from. */
const jobPlace = (s: GameState, j: Pick<JobPost, "remote" | "office" | "from">) => {
  if (j.remote === "remote") return j.from ? tr("Remote · from {{country}}", { country: countryLabel(j.from) }) : tr("Remote");
  const o = s.offices.find((x) => x.id === (j.office ?? s.hq));
  if (!o) return tr("Remote");
  const c = cityById(o.city);
  return tr("{{office}} · {{city}}, {{country}}", { office: officeName(o), city: tx(c.l), country: countryLabel(c.cc) });
};
import { budgetPage } from "../../engine/budget";
import { openDeep } from "../kit";
import { TeamPicker } from "../TeamPicker";
import { internLaw, internMaxDays, internMonths } from "../../engine/data/internLaw";
import { Orgs, OrgChart, OrgHow, LeadSuggestions } from "./Orgs";
import { seatLift } from "../../engine/seatStatus";
import { isCLevel, seatOf, jobGoal, staleJobs } from "../../engine/exec";
import { replacementOf, toReplace, type ExitRec } from "../../engine/exits";
import { Leavers } from "./Leavers";
import { useDeepTab, Kpi } from "../kit";
import { DaysOff } from "../DaysOff";
import { backOffice, peopleCare, raiseIn, topPerformers } from "../../engine/hr";
import { Roles } from "./Roles";
import { BackOfficeCard } from "./Budget";
import { JobMarket } from "./JobMarket";
import { AddMember, DutyPicker, Pager, PeopleList, TeamCalendar, Unassigned } from "./TeamViews";
import { targetKey } from "../../engine/work";
import { Fragment, useEffect, useState } from "react";
import { officePage, officeNow, officesWithRoom } from "../../engine/offices";
import {
  teamOf,
  fmt$,
  shortDate,
  year,
  type Allocation,
  type Applicant,
  type GameState,
  type JobPost,
  type Person,
  type RoleId,
  type Team as TeamT,
  type TargetRef,
} from "../../engine";
import { CHANNELS, CNAME, LV, MG, NAMES, TOP_MGR, cLevelPost, flag, roleOf, topRole } from "../../engine/data/people";
import { CITIES, cityById, homeCc } from "../../engine/data/offices";
import { ToolOptions } from "../ToolOptions";
import { ROLE_OPTIONS } from "../../engine/hiring";
import { candidate, hiring, terms } from "../../engine/jobMarket";
import { mgrTitle, paces, personCard, postTitle, workPlace, nextRound, promoRounds, staffRow } from "../../engine/people";
import { manualProducts } from "../../engine/orgs";
import { person } from "../../engine/core";
import { isTeamManager, otherManagers, teamAsks, teamForRole, teamNeeds, teamPage, teamState } from "../../engine/teamPage";
import { teamWork } from "../../engine/clientWork";
import { applicantSkills } from "../../engine/people";
import { adSkills, SKILL_DEF } from "../../engine/data/skills";
import { core, SCHED_DAYS, statusText, titleOf, SUSTAIN, nextTitle, LEAD_MIN } from "../../engine/people";
import { DUTIES } from "../../engine/work";
import { Av, Bar, CardModal, LeadAv, Pill, Tabs, type Props } from "../kit";
import { ManagerWarning } from "../ManagerWarning";
import { Flag, openPerson } from "../face";
import { techRank } from "../../engine/data/roleTools";
import { dispatch } from "../store";
import { RaiseButton } from "../RaiseButton";

export const targetName = (s: GameState, t: TargetRef) =>
  t.kind === "product"
    ? (s.products.find((p) => p.id === t.id)?.name ?? "?")
    : t.kind === "contract"
      ? tr("Client: {{v0}}", { v0: s.contracts.find((c) => c.id === t.id)?.client ?? "?" })
      : t.kind === "bizdev"
        ? tr("New business (find clients, build the brand)")
        : tr("Day job");
const sameT = (a: TargetRef, b: TargetRef) => JSON.stringify(a) === JSON.stringify(b);

function Record({ s, p }: { s: GameState; p: GameState["people"][number] }) {
  const c = personCard(s, p.id),
    pf = c.perf,
    b = c.next,
    q = 1 - Math.pow(1 - c.risk, 1 / 12);
  const rows = Object.entries(p.rec).sort((x, y) => y[1] - x[1]);
  return (
    <div className="stack" style={{ gap: 8, padding: "4px 0 8px" }}>
      <div className="row small" style={{ gap: 18 }}>
        <span>
          <span className="mute">{tr("Leadership")}</span> <b className="num">{Math.round(p.lead)}</b>
          {p.track === "ic" && p.level >= 2 ? <span className="dim"> {tr("(Team Lead needs {{v0}})", { v0: LEAD_MIN[3] })}</span> : null}
        </span>
        {b && (
          <span>
            <span className="mute">{tr("Next: {{v0}}", { v0: nextTitle(p) })}</span>{" "}
            <b className="num" title={b.mix ? say(b.mix) : undefined}>
              {say(b.k)} {Math.floor(b.v)}/{b.need}
            </b>
          </span>
        )}
        {pf && (
          <span>
            <span className="mute">{tr("Output vs {{peers}} peers", { peers: pf.peers })}</span>{" "}
            <b className="num">P{Math.round(pf.pct * 100)}</b>
          </span>
        )}
        <span>
          <span className="mute">{tr("Holiday left")}</span>{" "}
          <b className="num">
            {staffRow(s, p.id).vacLeft}/{staffRow(s, p.id).vacAllow}
          </b>
          {p.vac ? <span className="dim"> {tr("· booked {{days}}d", { days: p.vac.days })}</span> : null}
        </span>
        {!p.founder && (
          <span>
            <span className="mute">{tr("Chance of quitting")}</span>{" "}
            <b className={"num " + (q > 0.05 ? "bad" : q > 0.02 ? "warn" : "")}>{tr("{{v0}}%/mo", { v0: (q * 100).toFixed(1) })}</b>
          </span>
        )}
      </div>
      <div className="lbl">
        {tr("Work record since {{v0}} ({{workDays}} working days)", {
          v0: p.founder ? tr("the start") : tr("last promotion"),
          workDays: p.workDays,
        })}
      </div>
      {rows.length ? (
        <div className="rec">
          {rows.map(([k, v]) => (
            <span key={k}>
              <span className="mute">{tr(k)}</span> <b className="num">{v >= 10 ? Math.round(v) : v.toFixed(1)}</b>
            </span>
          ))}
        </div>
      ) : (
        <span className="mute small">{tr("Nothing yet.")}</span>
      )}
      {c.case && (
        <p className="small" style={{ margin: 0 }}>
          <b>{tr("Their case:")}</b> <span className="mute">{say(c.case)}</span>
        </p>
      )}
    </div>
  );
}

const CARD_PAGE = 24;
function People({ s }: { s: GameState }) {
  const [armed, setArmed] = useState(""),
    [pending, setPending] = useState<{ kind: "move" | "lead"; person: string; team: string } | null>(null);
  const [open, setOpen] = useState(""),
    [page, setPage] = useState(1);
  const pages = Math.max(1, Math.ceil(s.people.length / CARD_PAGE)),
    curPage = Math.min(page, pages),
    from = s.people.length ? (curPage - 1) * CARD_PAGE + 1 : 0,
    to = Math.min(curPage * CARD_PAGE, s.people.length),
    shown = s.people.slice(from ? from - 1 : 0, to);
  const goPage = (p: number) => {
    if (curPage === p) return;
    setPage(p);
    setOpen("");
    document.getElementById("main")?.scrollTo(0, 0);
  };
  return (
    <>
      <Pager page={curPage} pages={pages} from={from} to={to} total={s.people.length} onPage={goPage} />
      <div className="ptiles">
        {shown.map((p) => {
          const t = s.teams.find((x) => x.members.includes(p.id)),
            c = personCard(s, p.id);
          const techs = Object.entries(p.tp)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 6);
          return (
            <article key={p.id} className="ptile" style={t?.color ? { borderTopColor: t.color } : undefined}>
              <div className="row" style={{ gap: 10, alignItems: "flex-start", flexWrap: "nowrap" }}>
                <Av p={p} lg shirt={t?.color} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <button className="linkbtn" onClick={() => openPerson(p.id)}>
                    <b>
                      <Flag cc={p.cc} /> {p.founder ? tr("You") : p.name}
                    </b>
                  </button>
                  {(() => {
                    const w = workPlace(s, p);
                    return (
                      <div className="dim tiny" title={tr("From {{v0}}; works from {{l}}", { v0: tx(CNAME[p.cc] ?? p.cc), l: tx(w.l) })}>
                        {tr("works from")} <Flag cc={w.cc} /> {tx(w.l)}
                      </div>
                    );
                  })()}
                  <div className="mute small">
                    {titleOf(p)}
                    {p.internUntil != null
                      ? tr(" · {{v0}}d left", { v0: Math.max(0, p.internUntil - s.day) })
                      : c.probation
                        ? tr(" · probation")
                        : ""}
                  </div>
                  <div className="dim tiny">
                    {p.founder
                      ? tr("Since {{v0}} {{v1}}", { v0: shortDate(s, 0), v1: year(s, 0) })
                      : tr("Joined {{v0}} {{v1}} · {{trait}}", { v0: shortDate(s, p.hired), v1: year(s, p.hired), trait: p.trait })}
                  </div>
                </div>
                <span className="num small" title={tr("Monthly salary")}>
                  {fmt$(p.salary)}
                </span>
              </div>
              {(p.notice || (p.readySince != null && c.eligible)) && (
                <div>
                  {p.notice ? (
                    <Pill k="bad">{tr("Leaving in {{v0}}d", { v0: p.notice - s.day })}</Pill>
                  ) : (
                    <Pill k="acc">{tr("Wants promotion")}</Pill>
                  )}
                </div>
              )}
              <div className="small mute ell">{statusText(s, p, c)}</div>
              <div className="stack" style={{ gap: 4 }}>
                <SkillRows p={p} sm />
              </div>
              <div className="chips">
                {techs.map(([k, v]) => (
                  <span key={k} className={"tchip" + (v >= 80 ? " exp" : "")} title={`${k}: ${techRank(v)} (${Math.round(v)})`}>
                    {k}
                    <i style={{ width: `${v}%` }} />
                  </span>
                ))}
              </div>
              <div className="row" style={{ gap: 12 }}>
                <div
                  className="mini"
                  title={tr("Morale {{current}}, heading to {{target}}\n{{factors}}", {
                    current: Math.round(p.morale),
                    target: Math.round(c.morale.target),
                    factors: c.morale.parts
                      .filter((q) => q.k !== "Base")
                      .sort((q, r) => Math.abs(r.v) - Math.abs(q.v))
                      .slice(0, 4)
                      .map((q) => `${tr(q.k)} ${q.v > 0 ? "+" : "−"}${Math.abs(Math.round(q.v))}`)
                      .join("\n"),
                  })}
                >
                  <span>{tr("Morale")}</span>
                  <Bar v={p.morale} c={p.morale < 50 ? "var(--bad)" : p.morale < 65 ? "var(--warn)" : "var(--good)"} />
                </div>
                <div className="mini">
                  <span>{tr("Fatigue")}</span>
                  <Bar
                    v={p.fatigue}
                    c={p.fatigue > 70 ? "var(--bad)" : p.fatigue > SUSTAIN ? "var(--warn)" : "var(--info)"}
                    title={tr("Fatigue {{v0}}", { v0: Math.round(p.fatigue) })}
                  />
                </div>
              </div>
              <div className="row" style={{ gap: 4 }}>
                <button className="btn sm" onClick={() => openPerson(p.id)}>
                  {p.founder ? tr("Card") : tr("Card · salary · promote")}
                </button>
                {c.case && (
                  <button
                    className="btn sm primary"
                    title={tr("{{v0}} Opens the card to agree the salary.", { v0: say(c.case) })}
                    onClick={() => openPerson(p.id)}
                  >
                    {tr("Promote to {{v0}}…", { v0: nextTitle(p) })}
                  </button>
                )}
                <button
                  className="btn sm ghost"
                  style={{ marginLeft: "auto" }}
                  onClick={() => {
                    setOpen(open === p.id ? "" : p.id);
                    setPending(null);
                  }}
                  aria-expanded={open === p.id}
                  aria-label={tr("More for {{name}}", { name: p.name })}
                >
                  {p.founder ? tr("Team") : tr("Manage")} ⋯
                </button>
              </div>
              {open === p.id && (
                <div className="stack" style={{ background: "var(--panel2)", borderRadius: 8, padding: 10, gap: 8 }}>
                  {isCLevel(s, p) ? (
                    <span className="small mute">
                      {tr("{{v0}}: C-levels lead from the leadership team, not inside a team.", { v0: leaderPlace(s, p) })}
                    </span>
                  ) : (
                    <TeamPicker
                      s={s}
                      label={tr("Team of {{name}}", { name: p.name })}
                      value={t?.id ?? ""}
                      onChange={(v) => {
                        if (v && v !== (t?.id ?? "") && isTeamManager(s, p) && otherManagers(s, v, p.id).length) {
                          setPending({ kind: "move", person: p.id, team: v });
                          return;
                        }
                        setPending(null);
                        dispatch({ t: "moveMember", person: p.id, team: v });
                      }}
                    />
                  )}
                  {pending?.person === p.id && pending.kind === "move" && (
                    <ManagerWarning
                      s={s}
                      team={pending.team}
                      person={p.id}
                      onConfirm={() => {
                        dispatch({ t: "moveMember", person: p.id, team: pending.team });
                        setPending(null);
                      }}
                      onCancel={() => setPending(null)}
                    />
                  )}
                  {!p.founder && (
                    <div className="row" style={{ gap: 4 }}>
                      {c.canLead && (
                        <button
                          className="btn sm"
                          onClick={() => {
                            if (t && otherManagers(s, t.id, p.id).length) {
                              setPending({ kind: "lead", person: p.id, team: t.id });
                              return;
                            }
                            dispatch({ t: "toManagement", id: p.id });
                          }}
                          title={tr("Moves them to the management track")}
                        >
                          {tr("Make Team Lead")}
                        </button>
                      )}
                      <RaiseButton s={s} id={p.id} pct={10} label={tr("Raise 10%")} title={tr("+10% salary")} />
                      <button
                        className={"btn sm" + (armed === p.id ? " primary" : " ghost")}
                        onClick={() => {
                          if (armed === p.id) {
                            dispatch({ t: "letGo", id: p.id });
                            setArmed("");
                          } else setArmed(p.id);
                        }}
                      >
                        {armed === p.id ? tr("Confirm{{v0}}", { v0: c.severance.amt ? ` · ${fmt$(c.severance.amt)}` : "" }) : tr("Let go")}
                      </button>
                    </div>
                  )}
                  {pending?.person === p.id && pending.kind === "lead" && (
                    <ManagerWarning
                      s={s}
                      team={pending.team}
                      person={p.id}
                      onConfirm={() => {
                        dispatch({ t: "toManagement", id: p.id });
                        setPending(null);
                      }}
                      onCancel={() => setPending(null)}
                    />
                  )}
                  {!p.founder && <Record s={s} p={p} />}
                </div>
              )}
            </article>
          );
        })}
      </div>
      <Pager page={curPage} pages={pages} from={from} to={to} total={s.people.length} onPage={goPage} />
    </>
  );
}

/** Salary input with the live chance they accept. */
const MODES = perLang(
  () =>
    [
      ["onsite", tr("On-site")],
      ["hybrid", tr("Hybrid")],
      ["remote", tr("Remote")],
    ] as const,
);
function OfferBox({
  s,
  a,
  remote: post,
  base,
  label,
  onOffer,
  negotiate,
  offCc,
  onModeChange,
}: {
  s: GameState;
  a: Applicant & { intern?: boolean };
  remote: JobPost["remote"];
  base: number;
  label: string;
  onOffer: (sal: number, mode: JobPost["remote"], eng?: Eng, provider?: string) => void;
  negotiate?: boolean;
  offCc?: string;
  onModeChange?: (mode: JobPost["remote"]) => void;
}) {
  const [sal, setSal] = useState(a.counter ?? base),
    [remote, setRemote] = useState<JobPost["remote"]>(post),
    [eng0, setEng] = useState<Eng | "">("");
  // the default offer follows the selected work mode (new ask for that mode) and any counter they named
  useEffect(() => setSal(a.counter ?? base), [base, a.counter]);
  // [M123] the legal ways to take them on, for where they'd work
  const opts = offCc !== undefined || negotiate ? engOptions(s, a.cc, remote, sal, offCc) : [];
  const eng = (eng0 && opts.find((o) => o.eng === eng0)?.ok ? eng0 : opts.find((o) => o.ok)?.eng) as Eng | undefined,
    opt = opts.find((o) => o.eng === eng);
  // [#18] coming to live here from a country without free movement: a work permit first
  const { odds: p, permit: need } = candidate(s, a.id, remote, sal);
  const c = p > 0.7 ? "var(--good)" : p > 0.4 ? "var(--warn)" : "var(--bad)";
  return (
    <div className="offerbox">
      <div className="offerbox-primary">
        <div className="offerbox-row offerbox-pay">
          <label className="small mute" htmlFor={`o-${a.id}`}>
            {tr("Offer")}
          </label>
          <input
            id={`o-${a.id}`}
            type="number"
            step={50}
            value={sal}
            onChange={(e) => setSal(+e.target.value)}
            aria-label={tr("Monthly salary for {{name}}", { name: a.name })}
          />
          <span
            className="small"
            title={
              a.iv
                ? tr("After the interview you know what other offers they have")
                : tr("Estimate: interview them to learn about their other offers")
            }
          >
            <span className="pbar">
              <i style={{ width: `${p * 100}%`, background: c }} />
            </span>{" "}
            <b className="num">{Math.round(p * 100)}%</b>
            {a.iv ? "" : " " + tr("est.")}
          </span>
        </div>
        {negotiate && (
          <div className="seg" role="group" aria-label={tr("Where {{name}} would work", { name: a.name })}>
            {MODES.map(([m, l]) => (
              <button
                key={m}
                aria-pressed={remote === m}
                title={m === post ? tr("As posted") : tr("Change the work mode for this candidate")}
                onClick={() => {
                  setRemote(m);
                  onModeChange?.(m);
                }}
              >
                {l}
                {a.iv && a.pref === m ? " ★" : ""}
              </button>
            ))}
          </div>
        )}
        <button className="btn sm primary offerbox-go" onClick={() => onOffer(sal, remote, eng, opt?.provider ?? undefined)}>
          {label}
        </button>
      </div>
      {opts.length > 0 && (
        <div className="offerbox-row offerbox-secondary small">
          <span className="mute">{tr("Hire as")}</span>
          <div className="seg" role="group" aria-label={tr("How to employ {{name}}", { name: a.name })}>
            {opts.map((o) => (
              <button
                key={o.eng}
                disabled={!o.ok}
                aria-pressed={eng === o.eng}
                title={say(o.ok ? o.note : o.why)}
                onClick={() => setEng(o.eng)}
              >
                {o.eng === "eor" ? tr("EOR") : tx(ENG_L[o.eng])}
              </button>
            ))}
          </div>
          {opt && (
            <span className="tiny mute" title={say(opt.note)}>
              {tr("costs you")} <b className="num">{fmt$(opt.cost)}</b>
              {tr("/mo")}
              {opt.eng === "contractor" || opt.eng === "freelance" ? tr(" (their rate includes their own social security)") : ""}
            </span>
          )}
          {opts[0] && !opts[0].ok && <span className="tiny dim">{say(opts[0].why)}</span>}
        </div>
      )}
      {need && (
        <span className="tiny warn">
          {say(need)} {tr("If they say yes, they join when it's granted.")}
        </span>
      )}
    </div>
  );
}

/** [M118] target name, marked when the product's development is frozen */
const fzName = (s: GameState, x: TargetRef) =>
  x.kind === "product" && s.products.find((p) => p.id === x.id)?.frozen != null
    ? tr("{{name}} (frozen: no development)", { name: targetName(s, x) })
    : targetName(s, x);
function AllocEditor({ s, t }: { s: GameState; t: TeamT }) {
  const targets: TargetRef[] = [
    ...s.products.map((p) => ({ kind: "product", id: p.id }) as TargetRef),
    ...s.contracts.map((c) => ({ kind: "contract", id: c.id }) as TargetRef),
    { kind: "bizdev" },
  ];
  const nProd = t.alloc.filter((a) => a.target.kind === "product").length;
  const team = teamState(s, t.id),
    most = team.most ?? Infinity,
    dev = team.builds,
    frozen = (x: TargetRef) => x.kind === "product" && s.products.find((p) => p.id === x.id)?.frozen != null;
  // a development team can't pick a frozen product: there is nothing for it to build there
  const og = (s.orgs ?? []).find((o) => o.teams.includes(t.id)),
    inOrg = !!og && !manualProducts(og);
  const free = targets.filter(
    (x) =>
      !(inOrg && (x.kind === "product" || x.kind === "contract")) &&
      !t.alloc.some((a) => sameT(a.target, x)) &&
      !(x.kind === "product" && nProd >= most) &&
      !(dev && frozen(x)),
  );
  const nProj = team.projects,
    [keepEng, keepGtm] = team.keeps;
  const tot = t.alloc.reduce((a, x) => a + x.share, 0) || 1;
  const set = (alloc: Allocation[]) => dispatch({ t: "setAlloc", team: t.id, alloc });
  const jobsNow = t.alloc.filter((a) => a.target.kind === "contract"),
    jobPct = jobsNow.length ? jobsNow.reduce((a, x) => a + x.share, 0) / tot : (t.jobShare ?? 0.5);
  return (
    <div className="stack" style={{ gap: 8 }}>
      {og && (
        <p className="small good" style={{ margin: 0 }}>
          {og.duty === "clients"
            ? tr("{{name}} assigns client jobs to this team.", { name: tx(og.name) })
            : manualProducts(og)
              ? tr("{{name}} leaves this team's products to you: choose them here.", { name: tx(og.name) })
              : tr("{{name}} assigns products to this team. Set priorities on each product.", { name: tx(og.name) })}{" "}
          <button type="button" className="alink" onClick={() => openDeep("team", { team: "orgs" })}>
            {tr("Team → Organization")}
          </button>
        </p>
      )}
      <div className="row between small">
        <span className="mute">{t.manual ? tr("Fixed percentages") : tr("By workload: time goes where the work is")}</span>
        <div className="seg" role="group" aria-label={tr("How this team splits its time")}>
          <button aria-pressed={!t.manual} onClick={() => dispatch({ t: "teamMode", team: t.id, manual: false })}>
            {tr("By workload")}
          </button>
          <button aria-pressed={!!t.manual} onClick={() => dispatch({ t: "teamMode", team: t.id, manual: true })}>
            {tr("Fixed %")}
          </button>
        </div>
      </div>
      {/* [#220] a client team with fixed percentages: one share for client work, whichever clients it serves */}
      {t.manual && t.focus === "clients" && (
        <div className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) 120px 44px 30px" }}>
          <span className="small">
            {tr("Client work (every client job)")}
            <div className="dim tiny">
              {jobsNow.length
                ? jobsNow.map((a) => targetName(s, a.target)).join(", ")
                : tr("No job right now: the next client gets this share")}
            </div>
          </span>
          <input
            type="range"
            min={5}
            max={100}
            step={5}
            value={Math.round(jobPct * 100)}
            aria-label={tr("Share for client work")}
            onChange={(e) => dispatch({ t: "teamJobShare", team: t.id, v: +e.target.value / 100 })}
          />
          <span className="num r small">{Math.round(jobPct * 100)}%</span>
          <span />
        </div>
      )}
      {t.alloc.map((a, i) =>
        t.manual && t.focus === "clients" && a.target.kind === "contract" ? null : t.manual ? (
          <div key={i} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) 120px 44px 30px" }}>
            <span className="small">{fzName(s, a.target)}</span>
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={Math.round(a.share * 100)}
              aria-label={tr("Share for {{v0}}", { v0: fzName(s, a.target) })}
              onChange={(e) => set(t.alloc.map((x, k) => (k === i ? { ...x, share: +e.target.value / 100 } : x)))}
            />
            <span className="num r small">{Math.round((a.share / tot) * 100)}%</span>
            <button className="btn sm ghost" aria-label={tr("Remove")} onClick={() => set(t.alloc.filter((_, k) => k !== i))}>
              ×
            </button>
          </div>
        ) : (
          <div key={i} className="hbar" style={{ gridTemplateColumns: "minmax(0, 1fr) auto 44px 30px" }}>
            <span className="small" style={{ minWidth: 0 }}>
              {fzName(s, a.target)}
              <div className="dim tiny ell">{tx(a.why) ?? ""}</div>
            </span>
            <div className="seg" role="group" aria-label={tr("Priority of {{v0}}", { v0: fzName(s, a.target) })}>
              {(
                [
                  [0.5, "Low"],
                  [1, "Normal"],
                  [2, "High"],
                ] as const
              ).map(([v, l]) => (
                <button
                  key={l}
                  aria-pressed={(a.prio ?? 1) === v}
                  onClick={() => set(t.alloc.map((x, k) => (k === i ? { ...x, prio: v } : x)))}
                >
                  {l}
                </button>
              ))}
            </div>
            <span className="num r small" title={tr("Today's share, from the workload")}>
              {Math.round((a.share / tot) * 100)}%
            </span>
            <button className="btn sm ghost" aria-label={tr("Remove")} onClick={() => set(t.alloc.filter((_, k) => k !== i))}>
              ×
            </button>
          </div>
        ),
      )}
      {!t.manual && t.alloc.some((a) => a.target.kind === "product") && (
        <div
          className="row between small"
          title={tr(
            "Client deadlines can't take more than the rest. New offers' time estimates account for it, so you'll see which gigs still fit.",
          )}
        >
          <span className="mute">{tr("Always keep for products")}</span>
          <div className="seg" role="group" aria-label={tr("Protected product time")}>
            {[0, 0.2, 0.35, 0.5].map((v) => (
              <button key={v} aria-pressed={(t.keep ?? 0) === v} onClick={() => dispatch({ t: "teamKeep", team: t.id, keep: v })}>
                {v ? `${Math.round(v * 100)}%` : tr("None")}
              </button>
            ))}
          </div>
        </div>
      )}
      {(() => {
        const map = t.assign?.map ?? {},
          who = Object.keys(map);
        if (who.length) {
          const k2n = (k: string) => {
            const a = t.alloc.find((x) => targetKey(x.target) === k);
            return a ? targetName(s, a.target) : k;
          };
          return (
            <div
              className="stack"
              style={{ gap: 2 }}
              title={tr(
                "Hungarian algorithm (Kuhn 1955): each person takes 1–2 projects, by share of the work, knowing the tech, and staying where they were. Re-checked weekly.",
              )}
            >
              <span className="small mute">
                {tr(
                  "{{nProj}} projects, so each person takes 1–2 of them (Weinberg: 2 keep 80% of the time, everyone on all {{v1}} would keep {{v2}}%):",
                  { nProj, v1: nProj, v2: Math.round(keepEng * 100) },
                )}
              </span>
              {who.map((id) => {
                const p = s.people.find((x) => x.id === id);
                return p ? (
                  <span key={id} className="tiny">
                    <b>{tx(p.name)}</b>: {[...new Set(map[id])].map(k2n).join(" + ")}
                  </span>
                ) : null;
              })}
            </div>
          );
        }
        return nProj >= 2 ? (
          <span
            className={"small " + (nProj >= 3 ? "warn" : "mute")}
            title={tr("Weinberg (1992): every extra project costs time to switch context")}
          >
            {tr("Juggling {{nProj}} projects: engineers lose {{v1}}% of their time to switching, support and sales {{v2}}%.{{v3}}", {
              nProj,
              v1: Math.round((1 - keepEng) * 100),
              v2: Math.round((1 - keepGtm) * 100),
              v3: nProj > 2 * t.members.length ? tr(" Too few people to give each 1–2 projects: hire into this team.") : "",
            })}
          </span>
        ) : null;
      })()}
      {(() => {
        const w = team.thin;
        return w ? (
          <div className="alert tip">
            <div style={{ width: "100%" }}>
              <p style={{ margin: 0 }} className="small">
                {say(w)}
              </p>
              <button
                className="btn sm"
                style={{ marginTop: 6 }}
                title={tr("The new squad takes half the products (balanced by workload) and the people mostly working on them")}
                onClick={() => dispatch({ t: "splitTeam", id: t.id })}
              >
                {tr("Split into squads")}
              </button>
            </div>
          </div>
        ) : null;
      })()}
      {team.most != null && (
        <span className="tiny dim">
          {tr("Can take up to {{v0}} products: 2 per person{{v1}}", {
            v0: most,
            v1: nProd >= most ? tr(". Full: hire into this team to take more.") : ".",
          })}
        </span>
      )}
      {!t.alloc.length && (
        <span className="warn small">
          {tr("Not pointed at anything: {{v0}}", { v0: t.members.length ? tr("these people sit idle.") : tr("add people first.") })}
        </span>
      )}
      {free.length > 0 && (
        <select
          aria-label={tr("Add work for this team")}
          value=""
          onChange={(e) => {
            const x = free[+e.target.value];
            if (x) set([...t.alloc, { target: x, share: t.alloc.length ? 0.3 : 1 }]);
          }}
        >
          <option value="">{tr("+ Add work for {{name}}…", { name: teamLabel(t) })}</option>
          {free.map((x, i) => (
            <option key={i} value={i}>
              {fzName(s, x)}
            </option>
          ))}
        </select>
      )}
    </div>
  );
}

/** [M116] Leadership: not a team, a group that appears once you have a C-level. They run departments, not projects. */
function LeadershipGroup({ s }: { s: GameState }) {
  const cl = s.people.filter((p) => isCLevel(s, p)),
    me = s.people.find((p) => p.founder);
  if (!cl.length) return null;
  return (
    <div className="card stack" style={{ gap: 8, borderColor: "var(--acc)" }}>
      <div className="row between">
        <h3>{tr("Leadership")}</h3>
        <span className="dim small">
          {tr(
            "Not a team: C-levels lead departments, set goals in the executive meeting (Company → Leadership), and don't take project work",
          )}
        </span>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {me && (
          <button className="gitem row" style={{ gap: 8, cursor: "pointer" }} onClick={() => openPerson(me.id)}>
            <Av p={me} plain />
            <div style={{ textAlign: "left" }}>
              <b>{tr("You")}</b>
              <div className="tiny mute">
                {seatOf(me, s)}
                {teamOf(s, me.id) ? tr(" · also in {{name}}", { name: teamOf(s, me.id)!.name }) : ""}
              </div>
            </div>
          </button>
        )}
        {cl.map((p) => (
          <button key={p.id} className="gitem row" style={{ gap: 8, cursor: "pointer" }} onClick={() => openPerson(p.id)}>
            <Av p={p} plain />
            <div style={{ textAlign: "left" }}>
              <b>{tx(p.name)}</b>
              <div className="tiny mute">
                {titleOf(p)} · {p.activities[0] ? activityLabel(p.activities[0]) : tr("leading")}
                {!topRole(p.role)
                  ? tr(" · +{{v0}}% for their department", {
                      v0: seatLift(s, p).toFixed(1),
                    })
                  : ""}
              </div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}
function Teams({ s }: { s: GameState }) {
  const [name, setName] = useState(""),
    [view, setView] = useState<"list" | "cards">("list");
  return (
    <div className="stack">
      <Unassigned s={s} />
      {(s.orgs ?? []).length > 0 && (
        <p className="small mute" style={{ margin: 0 }}>
          {tr("Organizations, directors and the org chart:")}{" "}
          <button
            type="button"
            className="alink"
            onClick={() => {
              openDeep("team", { team: "orgs" });
            }}
          >
            {tr("Organization tab →")}
          </button>
        </p>
      )}
      <PromoRounds s={s} />
      {(() => {
        const leads = s.people.filter((p) => isTeamManager(s, p));
        return (
          <div className="card stack">
            <div className="cardh">
              <h3>{tr("Delegate to managers")}</h3>
              <span className="mute small">
                {leads.length
                  ? tr("{{length}} lead{{v1}}: {{v2}}", {
                      length: leads.length,
                      v1: leads.length > 1 ? "s" : "",
                      v2: leads.map((l) => `${l.name.split(" ")[0]} (leadership ${Math.round(l.lead)})`).join(", "),
                    })
                  : tr("Make someone a Team Lead to delegate")}
              </span>
            </div>
            <div className="row">
              {(
                [
                  ["vacation", tr("Holiday requests"), !leads.length],
                  ["promotions", tr("Promotions"), !leads.length],
                  ["headcount", tr("Headcount requests (only while 6 months of runway remain)"), !leads.length],
                  [
                    "retention",
                    tr("Resignations and outside offers (counter, promote or let go)"),
                    !leads.length && !backOffice(s).leads[0],
                  ],
                  [
                    "probation",
                    tr("Probation reviews (confirm unless they did no work, are in the bottom 10%, or are overpaid for poor output)"),
                    !leads.length && !backOffice(s).leads[0],
                  ],
                  [
                    "hiring",
                    tr(
                      "Hiring: team leads interview and make offers. Teams without a lead: their director, the role's chief, the Head of People, the COO or your CEO",
                    ),
                    !leads.length,
                  ],
                  ["budget", tr("Budget: yearly plan and monthly revisions (Finance lead or senior accountant)"), !budgetPage(s)?.lead],
                  ["payreview", tr("Annual pay review (People team lead)"), !backOffice(s).leads[0]],
                  [
                    "rebalance",
                    tr("Move people between teams (a Manager or Director)"),
                    !s.people.some((p) => isTeamManager(s, p) && p.level >= 4),
                  ],
                ] as const
              ).map(([k, l, off]) => (
                <label
                  key={k}
                  className="row small"
                  style={{ gap: 6 }}
                  title={
                    off
                      ? (k as string) === "budget"
                        ? tr("Needs an accountant (or a Finance team with a lead)")
                        : k === "payreview"
                          ? tr("Needs the Head of People or a People team with a Team Lead in it")
                          : undefined
                      : undefined
                  }
                >
                  <input
                    type="checkbox"
                    disabled={off}
                    checked={!!s.delegate[k]}
                    onChange={(e) => dispatch({ t: "delegate", key: k, v: e.target.checked })}
                  />
                  {l}
                </label>
              ))}
            </div>
            <p className="mute small" style={{ margin: 0 }}>
              {tr(
                "Leads decide for their own team; a Manager or Director decides for leads. Better leadership means fewer bad calls. Anyone without a manager still comes to you, unless there is a People lead (the Head of People, or a People team with a lead): then holidays go to them, and the People lead's own go to a hired CEO.",
              )}
            </p>
          </div>
        );
      })()}
      <p className="mute small">
        {tr(
          "A team splits its time across products, client contracts and new business: by workload (client deadlines first, then products by priority and work waiting), or by fixed percentages. Inside a product, each person does what their role allows: engineers build and fix, ops runs servers, support answers customers, marketing brings users, sales closes deals.",
        )}
      </p>
      <LeadershipGroup s={s} />
      <div className="row between">
        <span className="dim small">
          {tr("{{length}} {{v1}} · click one to open its card", { length: s.teams.length, v1: s.teams.length === 1 ? "team" : "teams" })}
        </span>
        <div className="seg" role="group" aria-label={tr("View")}>
          <button aria-pressed={view === "list"} onClick={() => setView("list")}>
            {tr("List")}
          </button>
          <button aria-pressed={view === "cards"} onClick={() => setView("cards")}>
            {tr("Cards")}
          </button>
        </div>
      </div>
      {view === "list" ? (
        <TeamList s={s} />
      ) : (
        <div
          className="grid gauto bal"
          style={{ gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))", ["--min" as string]: "340px", alignItems: "start" }}
        >
          {s.teams.map((t) => (
            <div key={t.id} className="card">
              <TeamCard s={s} t={t} />
            </div>
          ))}
        </div>
      )}
      <div className="card row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>{tr("New team")}</h3>
        <input
          type="text"
          placeholder={tr("e.g. Support, Sales & marketing, Finance, People")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          aria-label={tr("New team name")}
          style={{ width: 260 }}
        />
        <button
          className="btn"
          disabled={!name.trim()}
          onClick={() => {
            dispatch({ t: "newTeam", name });
            setName("");
          }}
        >
          {tr("Create team")}
        </button>
      </div>
    </div>
  );
}

const JOB_GROUPS: [string, string[]][] = perLang(() => [
  [tr("Engineering"), ["eng", "ops", "qa"]],
  [tr("Product"), ["product"]],
  [tr("Design"), ["design"]],
  [tr("Security"), ["security"]],
  [tr("Sales and marketing"), ["sales", "marketing"]],
  [tr("Customers"), ["support"]],
  [tr("Back office"), ["finance", "people", "legal"]],
]);
/** One pick per leadership job: the title carries the department and the level (no separate role + track + level). */
function mgrPositions(s: GameState): { v: string; l: string; taken?: string }[] {
  const leads = rolesIn(ROLE_OPTIONS, year(s))
    .filter((r) => r.d !== "exec")
    .map((r) => r.id);
  const top = (role: string, l: string) => ({ v: `${role}:${TOP_MGR}`, l, taken: s.people.find((p) => p.role === role)?.name });
  const out: { v: string; l: string; taken?: string }[] = [
      top("ceo", tr("CEO (chief executive): you become Founder & Chair")),
      top("coo", tr("COO (chief operating officer)")),
      top("cso", tr("CSO (chief strategy officer)")),
    ],
    seen = new Set<string>();
  for (let lvl = 3; lvl <= TOP_MGR; lvl++)
    for (const r of leads) {
      const l = mgrTitle(r, lvl);
      if (seen.has(l)) continue;
      seen.add(l);
      const holder =
        lvl === TOP_MGR ? s.people.find((p) => p.track === "mgr" && p.level >= TOP_MGR && mgrTitle(p.role, TOP_MGR) === l) : undefined;
      out.push({
        v: `${r}:${lvl}`,
        l:
          lvl === 3
            ? l
            : lvl === 4
              ? tr("{{l}} (manager)", { l })
              : lvl === 5
                ? tr("{{l}} (senior manager)", { l })
                : lvl === 6
                  ? tr("{{l}} (director)", { l })
                  : tr("{{l}} (executive)", { l }),
        taken: holder?.name,
      });
    }
  return out;
}

/** Who handles a job's applicants: you, or your recruiter within a brief. */
function BriefLine({ s, j }: { s: GameState; j: JobPost }) {
  const { people: hr, recruiting } = backOffice(s),
    [edit, setEdit] = useState(false),
    [minSk, setMinSk] = useState(j.brief?.minSk ?? terms(s, j).bar),
    [maxSal, setMaxSal] = useState(j.brief?.maxSal ?? Math.round((j.sal * 1.1) / 50) * 50),
    [modes, setModes] = useState<JobPost["remote"][]>(j.brief?.modes ?? [j.remote]),
    [office, setOffice] = useState(j.office ?? s.hq ?? "");
  const desks = s.offices.filter((o) => !o.sublet?.whole),
    at = (id?: string) => {
      const o = s.offices.find((x) => x.id === (id ?? s.hq));
      return o ? `${tx(officeName(o))}, ${tx(cityById(o.city).l)}` : "home";
    };
  const bym = j.brief?.by ? s.people.find((p) => p.id === j.brief!.by) : undefined;
  if (!hr.cap && !bym)
    return s.delegate.hiring && !hiring(s).deciders[j.id] ? (
      <div className="small warn" style={{ marginTop: 4 }}>
        {cLevelPost(j) ? tr("You choose who gets a C-level job.") : tr("No team lead: you choose who to hire.")}
      </div>
    ) : null;
  const who = (bym?.name ?? recruiting.posts.find(([id]) => id === j.id)?.[1] ?? hr.who).split(" ")[0];
  if (edit)
    return (
      <div className="row small" style={{ gap: 6, alignItems: "center", marginTop: 4 }}>
        <span className="mute">{tr("{{who}} hires skill ≥", { who })}</span>
        <input
          type="number"
          style={{ width: 60 }}
          aria-label={tr("Minimum skill")}
          value={minSk}
          onChange={(e) => setMinSk(+e.target.value)}
        />
        <span className="mute">{tr("up to")}</span>
        <input
          type="number"
          step={50}
          style={{ width: 86 }}
          aria-label={tr("Maximum salary")}
          value={maxSal}
          onChange={(e) => setMaxSal(+e.target.value)}
        />
        <span className="mute">{tr("/mo, as")}</span>
        {MODES.map(([m, l]) => (
          <label key={m} className="row" style={{ gap: 3 }}>
            <input
              type="checkbox"
              checked={modes.includes(m)}
              onChange={(e) => setModes(e.target.checked ? [...modes, m] : modes.filter((x) => x !== m))}
            />{" "}
            {l.toLowerCase()}
          </label>
        ))}
        {modes.some((m) => m !== "remote") && desks.length > 1 && (
          <>
            <span className="mute">{tr("at")}</span>
            <select aria-label={tr("Office")} value={office} onChange={(e) => setOffice(e.target.value)} style={{ width: "auto" }}>
              {desks.map((o) => (
                <option key={o.id} value={o.id}>
                  {tx(officeName(o))} · {tx(cityById(o.city).l)}
                  {o.id === s.hq ? tr(" (HQ)") : ""}
                </option>
              ))}
            </select>
          </>
        )}
        <button
          className="btn sm primary"
          disabled={!modes.length}
          onClick={() => {
            dispatch({ t: "briefJob", id: j.id, minSk, maxSal, modes, office: office || undefined });
            setEdit(false);
          }}
        >
          {tr("Hand over")}
        </button>
        <button className="btn sm ghost" onClick={() => setEdit(false)}>
          {tr("Cancel")}
        </button>
      </div>
    );
  return (
    <div className="row small" style={{ gap: 6, alignItems: "center", marginTop: 4 }}>
      {j.brief ? (
        <>
          <Pill k="good">{tr("Handed to {{who}}", { who })}</Pill>
          <span className="mute">
            {tr("skill ≥ {{minSk}} · up to {{v1}}/mo ·", { minSk: j.brief.minSk, v1: fmt$(j.brief.maxSal) })}{" "}
            {(j.brief.modes ?? [j.remote]).join(" or ")}
            {tr("{{v0}} · interviews weekly, emails you", {
              v0: (j.brief.modes ?? [j.remote]).some((m) => m !== "remote") ? ` at ${at(j.office)}` : "",
            })}
          </span>
          <button className="btn sm ghost" onClick={() => setEdit(true)}>
            {tr("Change")}
          </button>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "briefJob", id: j.id })}>
            {tr("Take it back")}
          </button>
        </>
      ) : (
        <button className="btn sm" onClick={() => setEdit(true)}>
          {tr("Hand it to {{who}}…", { who })}
        </button>
      )}
    </div>
  );
}

function jobPlanInfo(s: GameState, j: JobPost, stale: boolean): { text: string; title?: string; cls: string } | null {
  if (stale)
    return {
      text: tr("Not part of this quarter's plan"),
      title: tr("{{v0}}The {{q}} plan doesn't ask for this role: hire only if you still want it.", {
        v0: j.src ? tr("Asked for by an earlier plan ({{src}}). ", { src: say(j.src) }) : tr("Posted before this quarter's plan. "),
        q: s.exec?.q,
      }),
      cls: "warn",
    };
  if (j.src) return { text: tr("Asked for by: {{src}}", { src: say(j.src) }), title: tr("What asked for this post"), cls: "good" };
  const g = jobGoal(s, j.role);
  if (g)
    return {
      text: tr("For the quarter's plan: {{title}} ({{seat}})", { title: say(g.title), seat: g.seat }),
      cls: "good",
    };
  return s.exec?.held ? { text: tr("Not part of this quarter's plan"), cls: "dim" } : null;
}

function JobApplicants({ s, j }: { s: GameState; j: JobPost }) {
  const [modes, setModes] = useState<Record<string, JobPost["remote"]>>({});
  return j.apps.length ? (
    <div className="stack" style={{ gap: 12 }}>
      {j.apps.map((a) => {
        const mode = modes[a.id] ?? j.remote,
          { ask, said } = candidate(s, a.id, mode);
        return (
          <div key={a.id} className="candidate">
            <div className="candidate-head">
              <div className="who">
                <Av p={a} />
                <div>
                  <b>
                    {flag(a.cc)} {tx(a.name)}
                  </b>
                  {a.techs.length > 0 && (
                    <div className="small dim">
                      {a.techs
                        .map((tool) =>
                          a.iv && a.tp?.[tool] != null ? tr("{{tool}}: {{stage}}", { tool, stage: techRank(a.tp[tool]) }) : tool,
                        )
                        .join(" · ")}
                    </div>
                  )}
                  <small>
                    {a.screened && (
                      <>
                        <span className="good" title={tr("Your recruiter met two candidates and sent you the stronger one")}>
                          {tr("✓ screened")}
                        </span>{" "}
                        ·{" "}
                      </>
                    )}
                    {tx(CNAME[a.cc])} · {a.trait} ·{" "}
                    {a.iv && a.pref ? (
                      <span
                        className={a.pref === j.remote ? "good" : "warn"}
                        title={tr("Where they want to work from. Offering it makes them cheaper to sign; the opposite end costs you")}
                      >
                        {tr("wants {{v0}} ·", { v0: a.pref === "onsite" ? "on-site" : a.pref })}{" "}
                      </span>
                    ) : null}
                    {/* [#183] an interview shows the three skills the ad asks for */}
                    {a.iv
                      ? (() => {
                          const sx = applicantSkills(s, j.role, a.sk, a.lead);
                          return adSkills(j.role, roleOf(j.role).w)
                            .map((k) => `${tr(SKILL_DEF[k].l)} ${Math.round(sx[k])}`)
                            .join(" · ");
                        })()
                      : tr("skill ~{{v0}}–{{v1}}", { v0: Math.max(1, core(a) - 12), v1: core(a) + 12 })}{" "}
                    ·{" "}
                    {a.counter ? (
                      <>
                        {tr("would sign for")} <b>{fmt$(ask)}</b>
                      </>
                    ) : said ? (
                      <>
                        {tr("asks")} <b>{fmt$(ask)}</b>
                      </>
                    ) : (
                      <span title={tr("Interview them to learn their real number: other offers, and how they feel about the work mode")}>
                        {tr("would likely sign for ~{{v0}}", { v0: fmt$(ask) })}
                      </span>
                    )}
                  </small>
                </div>
              </div>
              <div className="row candidate-actions">
                {!a.iv && (
                  <button className="btn sm" onClick={() => dispatch({ t: "interview", job: j.id, app: a.id })}>
                    {tr("Interview")}
                  </button>
                )}
                <button className="btn sm ghost" onClick={() => dispatch({ t: "pass", job: j.id, app: a.id })}>
                  {tr("Pass")}
                </button>
              </div>
            </div>
            <OfferBox
              s={s}
              a={a}
              remote={mode}
              base={ask}
              label={tr("Make offer")}
              negotiate
              offCc={offCcOf(s, j.office)}
              onModeChange={(m) => setModes((x) => ({ ...x, [a.id]: m }))}
              onOffer={(sal, mode, eng, provider) => dispatch({ t: "hire", job: j.id, app: a.id, salary: sal, mode, eng, provider })}
            />
          </div>
        );
      })}
    </div>
  ) : (
    <p className="mute small">{tr("No applicants yet. They arrive over the next days.")}</p>
  );
}

/** Detail card for one open post, shown in the job-board modal (#324). */
export function JobDetail({ s, j }: { s: GameState; j: JobPost }) {
  const plan = jobPlanInfo(
      s,
      j,
      staleJobs(s).some((x) => x.id === j.id),
    ),
    team = s.teams.find((t) => t.id === j.team),
    teamName = team ? teamLabel(team) : cLevelPost(j) ? tr("Leadership") : tr("No team");
  return (
    <div className="stack jobdetail" style={{ gap: 12 }}>
      <div className="stack" style={{ gap: 4 }}>
        <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
          <div>
            <h2 style={{ margin: 0 }}>
              {postTitle(j.role, j.lvl, j.mgr)}
              {(j.count ?? 1) > 1 && <span className="mute"> ×{j.count}</span>}
            </h2>
            <p className="small mute" style={{ margin: "4px 0 0" }}>
              {tr("{{v0}}/mo · {{remote}} · {{place}} · {{v3}} · posted {{v4}} days ago", {
                v0: fmt$(j.sal),
                remote: j.remote,
                place: jobPlace(s, j),
                v3: teamName,
                v4: s.day - j.posted,
              })}
            </p>
          </div>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "closeJob", id: j.id })}>
            {tr("Close post")}
          </button>
        </div>
        <p className="small" style={{ margin: 0 }}>
          {j.lang && <b>{tr("Must know {{tool}}", { tool: j.lang })} · </b>}
          {tr("Asks for: {{skills}}", {
            skills: adSkills(j.role, roleOf(j.role).w)
              .map((k) => tr(SKILL_DEF[k].l))
              .join(", "),
          })}
        </p>
        {plan && (
          <p className={"small " + plan.cls} style={{ margin: 0 }} title={plan.title}>
            {plan.text}
          </p>
        )}
        <BriefLine s={s} j={j} />
      </div>
      <div className="stack" style={{ gap: 8 }}>
        <h3>
          {tr("Applicants")} <span className="mute">({j.apps.length})</span>
        </h3>
        <JobApplicants s={s} j={j} />
      </div>
    </div>
  );
}

const MON = perLang(() => [
  tr("Jan"),
  tr("Feb"),
  tr("Mar"),
  tr("Apr"),
  tr("May"),
  tr("Jun"),
  tr("Jul"),
  tr("Aug"),
  tr("Sep"),
  tr("Oct"),
  tr("Nov"),
  tr("Dec"),
]);
/** Company policy: when promotions are decided. */
function PromoRounds({ s }: { s: GameState }) {
  const cur = promoRounds(s),
    presets: [string, number[]][] = [
      [tr("Any time"), []],
      [tr("Once a year"), [cur.length === 1 ? cur[0] : 2]],
      [tr("Twice a year"), cur.length === 2 ? cur : [2, 8]],
      [tr("Quarterly"), [0, 3, 6, 9]],
    ];
  const kind = !cur.length ? 0 : cur.length === 1 ? 1 : cur.length === 2 ? 2 : cur.length === 4 && cur.join() === "0,3,6,9" ? 3 : -1;
  const waiting = s.people.filter((p) => p.readySince == null && staffRow(s, p.id).eligible).length;
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>{tr("Promotion rounds")}</h3>
        <span className="mute small">
          {cur.length ? tr("next: {{v0}}", { v0: nextRound(s) ?? tr("now") }) : tr("people ask when ready")}
          {waiting ? tr(" · {{waiting}} ready, waiting for the round", { waiting }) : ""}
        </span>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <div className="seg" role="group" aria-label={tr("How often")}>
          {presets.map(([l, m], i) => (
            <button key={l} aria-pressed={kind === i} onClick={() => dispatch({ t: "promoRounds", months: m })}>
              {l}
            </button>
          ))}
        </div>
        {cur.length > 0 && cur.length < 4 && (
          <div className="row" style={{ gap: 2 }} role="group" aria-label={tr("Months")}>
            {MON.map((m, i) => (
              <button
                key={m}
                className={"btn sm" + (cur.includes(i) ? " primary" : " ghost")}
                onClick={() =>
                  dispatch({ t: "promoRounds", months: cur.includes(i) ? cur : cur.length === 1 ? [i] : [...cur.slice(1), i] })
                }
              >
                {m}
              </button>
            ))}
          </div>
        )}
      </div>
      <span className="small dim">
        {cur.length
          ? tr(
              "People who are ready ask in the round's month, once per round; managers you delegated to decide then too. Between rounds nobody asks, and waiting for the round doesn't hurt morale.",
            )
          : tr("Anyone ready asks right away, and asks again 120 days after a no. Many requests through the year; rounds batch them.")}
      </span>
    </div>
  );
}

export function JobForm({ s, close }: { s: GameState; close: () => void }) {
  const yr = year(s);
  // a link elsewhere ("Hire a Marketing Manager") can pre-select the position
  // or, from Leavers, a whole profile to replace someone: {"role","lvl","mgr","team","remote","office","lang","sal","who"}
  const [pre] = useState(() => {
    const v = sessionStorage.getItem("sf.jobpos");
    sessionStorage.removeItem("sf.jobpos");
    if (!v) return null;
    if (v.startsWith("{")) {
      try {
        return JSON.parse(v) as {
          role: RoleId;
          lvl: number;
          mgr: boolean;
          team?: string;
          remote?: JobPost["remote"];
          office?: string;
          lang?: string;
          sal?: number;
          who?: string;
          minSk?: number;
          maxSk?: number;
          replaces?: string;
        };
      } catch {
        return null;
      }
    }
    const [r, l] = v.split(":");
    return { role: r as RoleId, lvl: +l || 1, mgr: !!l } as {
      role: RoleId;
      lvl: number;
      mgr: boolean;
      team?: string;
      remote?: JobPost["remote"];
      office?: string;
      lang?: string;
      sal?: number;
      who?: string;
      minSk?: number;
      maxSk?: number;
      replaces?: string;
    };
  });
  const [f, setF] = useState<{
    role: RoleId;
    lvl: number;
    sal: number;
    remote: JobPost["remote"];
    lang: string;
    chan: string;
    from: string;
    mgr: boolean;
    office: string;
  }>(() => {
    const role = pre?.role ?? "backend",
      lvl = pre?.lvl ?? 1,
      remote = pre?.remote ?? "hybrid",
      office = (pre?.office && s.offices.some((o) => o.id === pre.office) ? pre.office : officePage(s).hire[remote]) || s.hq || "";
    // the offer follows the office the hire lands in: a full HQ must not price a Kyiv desk at Barcelona pay
    return {
      office,
      mgr: pre?.mgr ?? false,
      role,
      lvl,
      sal: terms(s, { lvl, remote, role, office: office || undefined }).pay,
      remote,
      lang: pre?.lang ?? "",
      chan: backOffice(s).people.cap ? "inhouse" : "board",
      from: "",
    };
  });
  const [pickedTeam, setPickedTeam] = useState(() => s.teams.find((t) => t.id === pre?.team)?.id);
  // a C-level leads from outside the teams: there is none to choose
  const team = cLevelPost(f) ? "" : (pickedTeam ?? teamForRole(s, f.role));
  // [M119] keep the chosen office one with room for this way of working
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when the way of working or the office changes (the state object is changed in place)
  useEffect(() => {
    if (f.remote === "remote") return;
    const cur = s.offices.find((o) => o.id === f.office);
    const ok = officesWithRoom(s, f.remote);
    if ((!cur || !officeNow(s, cur).fits.includes(f.remote)) && ok.length && ok[0].id !== f.office)
      setF((x) => ({ ...x, office: ok[0].id, sal: terms(s, { ...x, office: ok[0].id }).pay }));
  }, [f.remote, f.office]);
  const [count, setCount] = useState(1);
  const { people: hr, recruiting } = backOffice(s),
    [hand, setHand] = useState(!!hr.cap),
    [minSk, setMinSk] = useState(pre?.minSk ?? 0),
    [maxSal, setMaxSal] = useState(0),
    [also, setAlso] = useState<JobPost["remote"][]>([]),
    [jobArmed, setJobArmed] = useState(false);
  const bar = minSk || terms(s, { ...f, lvl: f.mgr ? Math.max(2, f.lvl - 1) : f.lvl }).bar,
    cap = maxSal || Math.round((f.sal * 1.1) / 50) * 50;
  const mk = terms(s, { lvl: f.lvl, remote: "onsite", role: f.role, office: f.office || undefined }).pay,
    mkFrom = terms(s, f).pay,
    d = Math.round((f.sal / mkFrom - 1) * 100),
    ch = CHANNELS.find((c) => c[0] === f.chan)!,
    clash = f.mgr && s.teams.some((t) => t.id === team) ? otherManagers(s, team) : [],
    postJob = () => {
      const m = dispatch({
        t: "postJob",
        ...f,
        team,
        count: f.mgr ? 1 : count,
        replaces: pre?.replaces,
        from: f.from || undefined,
        mgr: f.mgr || undefined,
        office: f.office || undefined,
        brief: hand && hr.cap ? { minSk: bar, maxSal: cap, modes: also.filter((m) => m !== f.remote) } : undefined,
      });
      if (/posted/.test(m)) close();
    };
  return (
    <div className="card stack">
      <h3>{pre?.who ? tr("Replace {{who}}", { who: pre.who }) : tr("Post a job")}</h3>
      {pre?.who && (
        <p className="small mute" style={{ margin: 0 }}>
          {tr(
            "Same position, level, team, work mode and office{{v0}}. Salary at today's market rate{{v1}}.{{v2}} Change anything before posting.",
            {
              v0: pre.lang ? tr(", and must know {{lang}}", { lang: pre.lang }) : "",
              v1: pre.sal ? tr(" ({{v0}} earned {{v1}})", { v0: pre.who.split(" ")[0], v1: fmt$(pre.sal) }) : "",
              v2:
                pre.minSk != null && hr.cap
                  ? tr(" The recruiter's skill bar starts near theirs ({{v0}}): {{minSk}}–{{maxSk}}.", {
                      v0: pre.minSk + 10,
                      minSk: pre.minSk,
                      maxSk: pre.maxSk,
                    })
                  : "",
            },
          )}
        </p>
      )}
      <div className="grid g3">
        <div className="field" style={{ gridColumn: f.mgr ? "span 2" : undefined }}>
          <label htmlFor="jr">{tr("Position")}</label>
          <select
            id="jr"
            value={f.mgr ? `${f.role}:${f.lvl}` : f.role}
            onChange={(e) => {
              const [r, l] = e.target.value.split(":"),
                role = r as RoleId,
                mgr = !!l,
                lvl = mgr ? +l : f.mgr ? 1 : f.lvl;
              setF({ ...f, role, mgr, lvl, lang: role === f.role ? f.lang : "", sal: terms(s, { ...f, role, lvl }).pay });
              setJobArmed(false);
            }}
          >
            {JOB_GROUPS.map(([g, ds]) => {
              const rs = rolesIn(ROLE_OPTIONS, year(s)).filter((r) => ds.includes(r.d));
              return rs.length ? (
                <optgroup key={g} label={g}>
                  {rs.map((r) => (
                    <option key={r.id} value={r.id}>
                      {tx(r.l)}
                      {r.id === "sales"
                        ? tr(" (account executive)")
                        : r.id === "support"
                          ? tr(" (help desk)")
                          : r.id === "recruiter"
                            ? tr(" (HR, people ops)")
                            : ""}
                    </option>
                  ))}
                </optgroup>
              ) : null;
            })}
            <optgroup label={tr("Leadership: leads, managers, C-level")}>
              {mgrPositions(s).map((m) => (
                <option key={m.v} value={m.v} disabled={!!m.taken}>
                  {tx(m.l)}
                  {m.taken ? tr(" · taken by {{taken}}", { taken: m.taken }) : ""}
                </option>
              ))}
            </optgroup>
          </select>
        </div>
        {!f.mgr && (
          <div className="field">
            <label htmlFor="jl">{tr("Level")}</label>
            <select
              id="jl"
              value={f.lvl}
              onChange={(e) => {
                const l = +e.target.value;
                setF({ ...f, lvl: l, sal: terms(s, { ...f, lvl: l }).pay });
              }}
            >
              {LV.map((l, i) => (
                <option key={l} value={i}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        )}
        {!f.mgr && (
          <div className="field">
            <label htmlFor="jn">{tr("How many")}</label>
            <input
              id="jn"
              type="number"
              min={1}
              max={20}
              value={count}
              onChange={(e) => setCount(Math.max(1, Math.min(20, Math.round(+e.target.value || 1))))}
              title={tr("One post, several hires: it stays open until the last one joins")}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="js">{tr("Salary per month")}</label>
          <input id="js" type="number" step={100} value={f.sal} onChange={(e) => setF({ ...f, sal: +e.target.value })} />
        </div>
        <div className="field">
          <label htmlFor="jw">{tr("Where")}</label>
          <select id="jw" value={f.remote} onChange={(e) => setF({ ...f, remote: e.target.value as JobPost["remote"] })}>
            <option value="onsite">{tr("On-site · a desk each")}</option>
            <option value="hybrid">{tr("Hybrid · half a desk")}</option>
            <option value="remote">{tr("Remote · no desk")}</option>
          </select>
        </div>
        {f.remote !== "onsite" && (
          <div className="field">
            <label htmlFor="jf">{tr("Hire from")}</label>
            <PlaceSearch
              allowed={Object.keys(NAMES).filter((c) => c !== homeCc(s))}
              pick={(cc) => setF({ ...f, from: cc, sal: terms(s, { ...f, from: cc }).pay })}
            />
            <select
              id="jf"
              value={f.from}
              onChange={(e) => {
                const cc = e.target.value;
                setF({ ...f, from: cc, sal: terms(s, { ...f, from: cc }).pay });
              }}
            >
              <option value="">{tr("Anywhere")}</option>
              {Object.keys(NAMES)
                .filter((c) => c !== homeCc(s))
                .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b)))
                .map((c) => (
                  <option key={c} value={c}>
                    {countryLabel(c)}
                  </option>
                ))}
            </select>
          </div>
        )}
        {(f.remote !== "remote" || (hand && also.some((m) => m !== "remote"))) && s.offices.filter((o) => !o.sublet?.whole).length > 1 && (
          <div className="field">
            <label htmlFor="jo">{f.remote === "remote" ? tr("Office (for on-site or hybrid offers)") : tr("Office")}</label>
            <select
              id="jo"
              value={f.office}
              onChange={(e) => {
                const office = e.target.value;
                setF({ ...f, office, sal: terms(s, { ...f, office }).pay });
              }}
            >
              {s.offices
                .filter((o) => !o.sublet?.whole)
                .map((o) => {
                  const { left: r, fits } = officeNow(s, o),
                    ok = f.remote === "remote" || fits.includes(f.remote);
                  return (
                    <option key={o.id} value={o.id} disabled={!ok}>
                      {tx(officeName(o))} · {tx(cityById(o.city).l)}, {countryLabel(cityById(o.city).cc)}
                      {o.id === s.hq ? tr(" (HQ)") : ""} ·{" "}
                      {r > 0 ? tr("{{v0}} desk{{v1}} free", { v0: Math.floor(r * 2) / 2, v1: r === 1 ? "" : "s" }) : tr("full")}
                    </option>
                  );
                })}
            </select>
            <span className="tiny dim">
              {tr(
                "Free desks count the people there and the posts already hiring for it. Full offices can't take on-site or hybrid hires.",
              )}
            </span>
          </div>
        )}
        {f.remote !== "remote" && s.offices.length > 0 && !officesWithRoom(s, f.remote).length && (
          <p className="warn small">
            {tr("No office has a free desk for a{{v0}} hire. Lease more desks (Company → Offices), or post it remote.", {
              v0: f.remote === "onsite" ? tr("n on-site") : " hybrid",
            })}
          </p>
        )}
        <div className="field">
          <label htmlFor="jc">{tr("Channel")}</label>
          <select id="jc" value={f.chan} onChange={(e) => setF({ ...f, chan: e.target.value })}>
            {CHANNELS.map((c) => (
              <option key={c[0]} value={c[0]} disabled={c[0] === "inhouse" && !hr.cap}>
                {c[1]}
                {c[2] ? ` · ${fmt$(c[2])}` : ""}
              </option>
            ))}
          </select>
        </div>
        {!cLevelPost(f) && (
          <div className="field">
            <label htmlFor="jt">{tr("Team")}</label>
            <TeamPicker
              s={s}
              id="jt"
              label={tr("Team")}
              value={team}
              onChange={(v) => {
                setPickedTeam(v);
                setJobArmed(false);
              }}
            />
          </div>
        )}
        <div className="field">
          <label htmlFor="jg">{tr("Must know")}</label>
          <select id="jg" value={f.lang} onChange={(e) => setF({ ...f, lang: e.target.value })}>
            <option value="">{tr("Anything")}</option>
            <ToolOptions role={f.role} yr={yr} />
          </select>
        </div>
      </div>
      <WorkModes cur={f.remote} yr={yr} pick={(m) => setF({ ...f, remote: m })} />
      {clash.length > 0 && <ManagerWarning s={s} team={team} />}
      <p className="small mute">
        {tr("Market rate for a {{v0}} {{l}} in {{yr}}:", { v0: LV[f.lvl], l: roleOf(f.role).l, yr })} <b className="num">{fmt$(mk)}</b>
        /month
        {f.from && f.remote !== "onsite" ? (
          <>
            {tr(", in {{v0}} ≈", { v0: CNAME[f.from] })}{" "}
            <b className="num">{fmt$(Math.round((mk * (CITIES.find((c) => c.cc === f.from)?.pay ?? 0.7)) / 50) * 50)}</b>
          </>
        ) : (
          ""
        )}
        {tr(". You offer {{v0}} market: expect {{v1}} applicants. {{v2}}", {
          v0: d >= 0 ? tr("{{d}}% above", { d }) : tr("{{v0}}% below", { v0: -d }),
          v1: d >= 10 ? tr("lots of") : d >= -5 ? tr("a steady trickle of") : tr("very few"),
          v2:
            ch[0] === "recruiter"
              ? tr("The recruiter charges {{v0}} on hire and sends stronger people.", { v0: fmt$(f.sal * 12 * 0.15) })
              : tr("Posting costs {{v0}}.", { v0: fmt$(ch[2]) }),
        })}
      </p>
      {hr.cap ? (
        <div className="row small" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <label className="row" style={{ gap: 6 }}>
            <input type="checkbox" checked={hand} onChange={(e) => setHand(e.target.checked)} />{" "}
            {tr("Hand it to {{v0}} (your least busy recruiter): they interview, hire the best who meets", {
              v0: (recruiting.next ?? hr.who).split(" ")[0],
            })}
          </label>
          {hand && (
            <>
              <span className="mute">{tr("skill ≥")}</span>
              <input
                type="number"
                min={0}
                max={100}
                style={{ width: 64 }}
                aria-label={tr("Minimum skill")}
                value={bar}
                onChange={(e) => setMinSk(+e.target.value)}
              />
              <span className="mute">{tr("for up to")}</span>
              <input
                type="number"
                step={50}
                style={{ width: 90 }}
                aria-label={tr("Maximum salary")}
                value={cap}
                onChange={(e) => setMaxSal(+e.target.value)}
              />
              <span className="mute">{tr("/month, and email you.")}</span>
              <span className="mute">{tr("They may also offer")}</span>
              {MODES.filter(([m]) => m !== f.remote).map(([m, l]) => (
                <label key={m} className="row" style={{ gap: 4 }}>
                  <input
                    type="checkbox"
                    checked={also.includes(m)}
                    onChange={(e) => setAlso(e.target.checked ? [...also, m] : also.filter((x) => x !== m))}
                  />{" "}
                  {l.toLowerCase()}
                </label>
              ))}
            </>
          )}
        </div>
      ) : (
        <p className="dim small">
          {tr("With a recruiter on the team you could hand jobs over: they'd interview and hire within a skill bar and salary you set.")}
        </p>
      )}
      <div className="row">
        {clash.length > 0 && jobArmed ? (
          <>
            <button className="btn primary" onClick={postJob}>
              {tr("Post anyway")}
            </button>
            <button className="btn ghost" onClick={() => setJobArmed(false)}>
              {tr("Cancel")}
            </button>
          </>
        ) : (
          <>
            <button className="btn primary" onClick={() => (clash.length > 0 ? setJobArmed(true) : postJob())}>
              {tr("Post the job")}
            </button>
            <button className="btn ghost" onClick={close}>
              {tr("Cancel")}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** Leavers not yet replaced: one click opens the job form with their profile. */
export const replaceExit = (e: ExitRec) => sessionStorage.setItem("sf.jobpos", JSON.stringify(replacementOf(e)));
function ReplaceList({ s, open }: { s: GameState; open: () => void }) {
  const list = toReplace(s).slice(0, 6);
  if (!list.length) return null;
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Open a position to replace")}</h3>
      <span className="dim tiny">
        {tr("Hiring takes weeks: start while they serve their notice, and the new person can overlap for a handover.")}
      </span>
      {list.map((e) => (
        <div key={e.id + e.d} className="row between small" style={{ gap: 8 }}>
          <span>
            <b>{tx(e.name)}</b>{" "}
            <span className="mute">
              · {e.role}
              {e.level ? tr(", level {{level}}", { level: e.level }) : ""} ·{" "}
            </span>
            {e.soon ? (
              <span className="warn">
                {tr("on notice, leaves in {{v0}} day{{v1}}", { v0: e.d - s.day, v1: e.d - s.day === 1 ? "" : "s" })}
              </span>
            ) : (
              <span className="mute">
                {e.kind === "let go" ? tr("let go") : e.kind === "contract ended" ? tr("Contract ended") : e.kind} {shortDate(s, e.d)}
              </span>
            )}
            {e.regret ? <span className="warn"> {tr("· a top performer")}</span> : null}
          </span>
          <span className="row" style={{ gap: 4 }}>
            <button
              className="btn sm primary"
              onClick={() => {
                replaceExit(e);
                open();
              }}
            >
              {tr("Replace {{v0}}", { v0: e.name.split(" ")[0] })}
            </button>
            <button
              className="btn sm ghost"
              title={tr("Don't replace: remove from this list")}
              onClick={() => dispatch({ t: "dismissExit", id: `${e.id}@${e.d}` })}
            >
              ✕
            </button>
          </span>
        </div>
      ))}
    </div>
  );
}

/** [M120] Desks short for on-site or hybrid hiring while some are sublet: end a sublet from here. */
function SubletDesks({ s }: { s: GameState }) {
  const subs = s.offices.filter((o) => o.sublet);
  if (!subs.length) return null;
  const { free, promised: want } = officePage(s);
  if (free >= Math.max(1, want) - 1e-9) return null;
  return (
    <div className="alert warn">
      <div className="stack" style={{ gap: 6, width: "100%" }}>
        <b>
          {tr("{{v0}}, and you sublet {{v1}}", {
            v0:
              free < 1
                ? tr("No desk free")
                : tr("{{free}} desk{{v1}} free for {{want}} on-site or hybrid opening{{v3}}", {
                    free,
                    v1: free === 1 ? "" : "s",
                    want,
                    v3: want === 1 ? "" : "s",
                  }),
            v1: subs.reduce((a, o) => a + o.sublet!.desks, 0),
          })}
        </b>
        {subs.map((o) => {
          const u = o.sublet!,
            fee = u.whole ? u.rent * 3 : 0;
          return (
            <div key={o.id} className="row between small" style={{ gap: 10 }}>
              <span>
                <b>{tx(officeName(o))}</b>
                {tr(": {{who}} rents {{v1}} for {{v2}}/mo{{v3}}. Ending it frees {{desks}} desks{{v5}}; you lose {{v6}}/mo of income.", {
                  who: u.who,
                  v1: u.whole ? tr("the whole office") : `${u.desks} desks`,
                  v2: fmt$(u.rent),
                  v3: u.whole ? tr(", until {{v0}}", { v0: shortDate(s, u.until) }) : tr(", month to month"),
                  desks: u.desks,
                  v5: fee ? tr(" and costs {{v0}} (three months' rent)", { v0: fmt$(fee) }) : tr(" at no cost"),
                  v6: fmt$(u.rent),
                })}
              </span>
              <button
                className="btn sm"
                disabled={fee > s.cash}
                title={fee > s.cash ? tr("Needs {{v0}}", { v0: fmt$(fee) }) : ""}
                onClick={() => dispatch({ t: "endSublet", id: o.id })}
              >
                {tr("End the sublet")}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
/** [#18] Hires and moves waiting for a work permit. */
export function Permits({ s }: { s: GameState }) {
  const ps = s.permits ?? [];
  if (!ps.length) return null;
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Waiting for work permits ({{n}})", { n: ps.length })}</h3>
      {ps.map((x) => (
        <div key={x.id} className="row between small" style={{ flexWrap: "wrap", gap: 6 }}>
          <span>
            <b>{tx(x.name)}</b> · {x.kind === "hire" ? tr("new hire") : tr("relocation")} · <Flag cc={x.cc} /> {countryLabel(x.cc)} →{" "}
            {countryLabel(x.dest)}
          </span>
          <span className="mute">
            {tr(x.routeName)} · {tr("decision {{date}}", { date: shortDate(s, x.ready) })} ·{" "}
            {tr("{{p}}% refused", { p: Math.round(x.refuse * 100) })}
          </span>
        </div>
      ))}
    </div>
  );
}
/** Relocations accepted (now or when a permit was granted) but waiting for a free desk. */
export function RelocHolds({ s }: { s: GameState }) {
  const hs = s.relocHolds ?? [];
  if (!hs.length) return null;
  return (
    <div className="card stack" style={{ gap: 8 }} data-reloc-holds="">
      <h3>{tr("Relocations waiting for a desk ({{n}})", { n: hs.length })}</h3>
      {hs.map((h) => {
        const p = s.people.find((x) => x.id === h.pid),
          o = s.offices.find((x) => x.id === h.office);
        if (!p || !o) return null;
        const mode = p.mode === "hybrid" ? "hybrid" : "onsite",
          alts = s.offices.filter((x) => x.id !== o.id && x.city === o.city && officeNow(s, x).fits.includes(mode)).slice(0, 3);
        return (
          <div key={h.id} className="stack" style={{ gap: 6, borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <div className="row between small" style={{ gap: 8, flexWrap: "wrap" }}>
              <span>
                <b>{p.name}</b> · {tx(officeName(o))} ({tx(cityById(o.city).l)}) {h.permit && <Pill k="info">{tr("permit granted")}</Pill>}
              </span>
              <span className="mute">{tr("{{days}} days left", { days: Math.max(0, h.until - s.day) })}</span>
            </div>
            <span className="small mute">
              {tr("No free desk yet. Choose another office, open Offices to rent space in {{city}}, or wait.", {
                city: tx(cityById(o.city).l),
              })}
            </span>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {alts.map((a) => (
                <button key={a.id} className="btn sm" onClick={() => dispatch({ t: "relocHold", id: h.id, op: "office", office: a.id })}>
                  {tr("Move to {{office}}", { office: officeName(a) })}
                </button>
              ))}
              <button className="btn sm" onClick={() => dispatch({ t: "relocHold", id: h.id, op: "wait" })}>
                {tr("Wait {{days}} more days", { days: 14 })}
              </button>
              <button className="btn sm ghost" onClick={() => openDeep("company", { company: "offices" })}>
                {tr("Offices")}
              </button>
              <button className="btn sm ghost" onClick={() => dispatch({ t: "relocHold", id: h.id, op: "cancel" })}>
                {tr("Cancel the relocation")}
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
/** [#298] Country hiring preferences: marked countries steer automatic posts and inbound hires. */
function HiringCountries({ s }: { s: GameState }) {
  const prefs = officePage(s);
  if (!s.offices.length && !prefs.prefer.length && !prefs.avoid.length) return null;
  const ccs = [...new Set([...s.offices.map((o) => cityById(o.city).cc), ...s.people.map((p) => p.cc), ...prefs.prefer, ...prefs.avoid])]
    .filter((cc) => !!cc && !!CNAME[cc])
    .sort((a, b) => countryLabel(a).localeCompare(countryLabel(b)));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div>
        <h3>{tr("Hiring countries")}</h3>
        <span className="small mute">
          {tr("Automatic job posts use preferred countries first and avoid the rest. Manual posts can still choose any office.")}
        </span>
      </div>
      <div className="grid g2" style={{ gap: "6px 16px" }}>
        {ccs.map((cc) => {
          const cur = prefs.prefer.includes(cc) ? "prefer" : prefs.avoid.includes(cc) ? "avoid" : "";
          return (
            <div key={cc} className="row between" style={{ gap: 8 }}>
              <span className="small">
                <Flag cc={cc} /> {countryLabel(cc)}
              </span>
              <div className="seg" role="group" aria-label={tr("Hiring preference for {{country}}", { country: countryLabel(cc) })}>
                <button
                  type="button"
                  aria-pressed={cur === "prefer"}
                  onClick={() => dispatch({ t: "hiringPref", cc, pref: cur === "prefer" ? "" : "prefer" })}
                >
                  {tr("Prefer")}
                </button>
                <button
                  type="button"
                  aria-pressed={cur === "avoid"}
                  onClick={() => dispatch({ t: "hiringPref", cc, pref: cur === "avoid" ? "" : "avoid" })}
                >
                  {tr("Avoid")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/** [#301] Recruiting workload and advice to add a recruiter when hiring outgrows the people team. */
function RecruitingCapacity({ s, onHire }: { s: GameState; onHire: () => void }) {
  const a = backOffice(s).recruiting;
  if (!a.openings) return null;
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <h3>{tr("Recruiting capacity")}</h3>
          <span className="small mute">
            {tr("{{openings}} open position{{v1}} · {{recruiters}} recruiter{{v3}} · coverage {{v2}}%", {
              openings: a.openings,
              v1: a.openings === 1 ? "" : "s",
              recruiters: a.recruiters,
              v3: a.recruiters === 1 ? "" : "s",
              v2: Math.round(a.coverage * 100),
            })}
          </span>
        </div>
        <Pill k={a.short ? "warn" : "good"}>{a.short ? tr("Stretched") : tr("Covered")}</Pill>
      </div>
      {a.short && (
        <div className="alert warn">
          <div className="stack" style={{ gap: 6, width: "100%" }}>
            <span className="small">
              {tr(
                "One recruiter runs about a dozen open roles at a time. With {{openings}} open position{{v1}} and {{recruiters}} recruiter{{v3}}, add a recruiter to keep sourcing and screening at full strength.",
                {
                  openings: a.openings,
                  v1: a.openings === 1 ? "" : "s",
                  recruiters: a.recruiters,
                  v3: a.recruiters === 1 ? "" : "s",
                },
              )}
            </span>
            <div>
              <button type="button" className="btn sm" onClick={onHire}>
                {tr("Hire a recruiter")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Hiring({ s }: { s: GameState }) {
  const why = say(hiring(s).remote); // no desk free? you can still offer remote
  const [form, setForm] = useState(() => !!sessionStorage.getItem("sf.jobpos"));
  const [team, setTeam] = useState("");
  // [M120] the inbox of applications folds away (remembered between visits)
  const [inOpen, setInOpen] = useState(() => localStorage.getItem("sf.inboundOpen") !== "0");
  // [#324] the open-positions board folds away too, and each post opens in a detail modal instead of inline cards
  const [jobsOpen, setJobsOpen] = useState(() => localStorage.getItem("sf.jobsOpen") !== "0");
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const [inModes, setInModes] = useState<Record<string, JobPost["remote"]>>({});
  const openJob = openJobId ? s.jobs.find((j) => j.id === openJobId) : undefined;
  const stale = staleJobs(s),
    duplicates = teamPage(s).duplicates,
    openCount = s.jobs.reduce((n, j) => n + (j.count ?? 1), 0),
    openApps = s.jobs.reduce((n, j) => n + j.apps.length, 0);
  const openRecruiter = () => {
    const peopleTeam = teamForRole(s, "recruiter") || s.teams[0]?.id;
    sessionStorage.setItem("sf.jobpos", JSON.stringify({ role: "recruiter", lvl: 1, team: peopleTeam }));
    setForm(false);
    setTimeout(() => setForm(true));
  };
  return (
    <div className="stack" style={{ gap: 16 }}>
      <HiringCountries s={s} />
      <RecruitingCapacity s={s} onHire={openRecruiter} />
      <TeamAsks s={s} />
      <Permits s={s} />
      <RelocHolds s={s} />
      {why && (
        <div className="alert warn">
          <div>
            <b>{tr("You can't hire yet")}</b>
            <p>{why}</p>
          </div>
        </div>
      )}
      <SubletDesks s={s} />
      {s.company && <BackOfficeCard s={s} d="people" />}
      <div className="card">
        <div className="cardh">
          <h3>
            <button
              type="button"
              className="linkbtn"
              aria-expanded={inOpen}
              title={inOpen ? tr("Collapse") : tr("Expand")}
              onClick={() => {
                const v = !inOpen;
                setInOpen(v);
                localStorage.setItem("sf.inboundOpen", v ? "1" : "0");
              }}
            >
              {tr("{{v0}} People who wrote to you{{v1}}", { v0: inOpen ? "▾" : "▸", v1: s.inbound.length ? ` (${s.inbound.length})` : "" })}
            </button>
          </h3>
          <span className="mute small">{tr("Job requests and internships arrive as your reputation grows")}</span>
        </div>
        {!inOpen ? null : s.inbound.length ? (
          <div className="stack">
            {s.inbound.map((a) => {
              const mode = inModes[a.id] ?? "onsite",
                { cc: where, ask, said } = candidate(s, a.id, mode);
              return (
                <div key={a.id} className="candidate">
                  <div className="candidate-head">
                    <div className="who">
                      <Av p={a.back ? { ...a, id: a.back.split("@")[0] } : a} />
                      <div>
                        <b>
                          {flag(a.cc)} {tx(a.name)}
                        </b>{" "}
                        {a.intern ? (
                          <>
                            <Pill k="acc">{tr("Internship")}</Pill>{" "}
                            <span className="mute small" title={internLaw(where)}>
                              {tr("{{n}} months", { n: internMonths(where) })}
                              {internMaxDays(where)
                                ? ` · ${tr("max {{n}} months by law", { n: Math.round(internMaxDays(where)! / 30) })}`
                                : ""}
                            </span>
                          </>
                        ) : (
                          <Pill>{roleOf(a.role).l}</Pill>
                        )}
                        {a.back && (
                          <>
                            {" "}
                            <Pill k="good">{tr("Former employee")}</Pill>
                          </>
                        )}
                        <div className="mute small">
                          {tx(a.note)} {roleOf(a.role).l} ·{" "}
                          {a.counter ? (
                            <>
                              {tr("would sign for")} <b>{fmt$(ask)}</b>
                              {tr("/mo")}
                            </>
                          ) : said ? (
                            <>
                              {tr("asks")} <b>{fmt$(ask)}</b>
                              {tr("/mo")}
                            </>
                          ) : (
                            <span
                              title={tr("Interview them to learn their real number: other offers, and how they feel about the work mode")}
                            >
                              {tr("would likely sign for ~{{v0}}/mo", { v0: fmt$(ask) })}
                            </span>
                          )}{" "}
                          {tr("· answer within {{v0}} days", { v0: a.exp - s.day })}
                        </div>
                        <div className="small">
                          {a.iv && a.pref ? (
                            <span title={tr("Where they want to work from")}>
                              {tr("wants {{v0}} ·", { v0: a.pref === "onsite" ? "on-site" : a.pref })}{" "}
                            </span>
                          ) : null}
                          {a.iv ? (
                            <>
                              {tr("Skill {{v0}} · potential reading", { v0: Math.round(core(a)) })}{" "}
                              <b className="num">{a.signal == null ? "?" : `×${a.signal.toFixed(2)}`}</b>{" "}
                              <span className="dim">{tr("(interviews are ±0.25)")}</span>
                            </>
                          ) : (
                            <>
                              {tr("Skill ~{{v0}}–{{v1}} · potential unknown", {
                                v0: Math.max(1, Math.round(core(a)) - 12),
                                v1: Math.round(core(a)) + 12,
                              })}
                            </>
                          )}
                          {a.techs.length ? <span className="dim"> · {a.techs.join(", ")}</span> : null}
                        </div>
                      </div>
                    </div>
                    <div className="row candidate-actions">
                      {!a.iv && (
                        <button className="btn sm" onClick={() => dispatch({ t: "interviewInbound", id: a.id })}>
                          {tr("Interview · €50")}
                        </button>
                      )}
                      <button className="btn sm ghost" onClick={() => dispatch({ t: "dismissInbound", id: a.id })}>
                        {tr("Pass")}
                      </button>
                    </div>
                  </div>
                  {!why && (
                    <OfferBox
                      s={s}
                      a={a}
                      remote={mode}
                      base={ask}
                      label={a.intern ? tr("Offer internship") : tr("Make offer")}
                      negotiate
                      offCc={offCcOf(s, officePage(s).hire[mode] ?? s.hq)}
                      onModeChange={(m) => setInModes((x) => ({ ...x, [a.id]: m }))}
                      onOffer={(sal, mode, eng, provider) =>
                        dispatch({ t: "hireInbound", id: a.id, team: team || teamForRole(s, a.role), salary: sal, mode, eng, provider })
                      }
                    />
                  )}
                </div>
              );
            })}
            <div className="row small">
              <span className="mute">{tr("New people join")}</span>
              <TeamPicker
                s={s}
                label={tr("New people join")}
                value={team || (s.inbound[0] ? teamForRole(s, s.inbound[0].role) : "")}
                onChange={setTeam}
                allowNone={false}
                style={{ width: 220 }}
              />
            </div>
          </div>
        ) : (
          <p className="mute small">
            {s.company && s.company.form !== "sole"
              ? tr("Nobody yet. A better reputation brings more people to your door.")
              : tr("Once you have a limited company, people will start asking you for jobs and internships.")}
          </p>
        )}
      </div>
      {!form && (
        <ReplaceList
          s={s}
          open={() => {
            setForm(false);
            setTimeout(() => setForm(true));
          }}
        />
      )}
      {form ? (
        <JobForm s={s} close={() => setForm(false)} />
      ) : (
        <div className="row" style={{ gap: 8 }}>
          <button className="btn primary" disabled={!!why} onClick={() => setForm(true)}>
            {tr("Post a job")}
          </button>
          {stale.length > 0 && (
            <button
              className="btn"
              title={tr("Posted before the {{q}} plan, which doesn't ask for: {{v1}}", {
                q: s.exec?.q,
                v1: stale.map((j) => j.role).join(", "),
              })}
              onClick={() => dispatch({ t: "closeStaleJobs" })}
            >
              {tr("Close posts the plan no longer needs ({{length}})", { length: stale.length })}
            </button>
          )}
          {duplicates.length > 0 && (
            <button
              className="btn"
              title={tr("Same role for the same team posted more than once: keeps the post with the most applicants")}
              onClick={() => dispatch({ t: "closeDupJobs" })}
            >
              {tr("Close duplicate posts ({{length}})", { length: duplicates.length })}
            </button>
          )}
        </div>
      )}
      {/* [M118] open positions grouped by the team they join; [#324] compact table + detail modal */}
      <div className="card pad0 jobsboard">
        <div className="cardh" style={{ padding: "12px 14px" }}>
          <h3 style={{ margin: 0 }}>
            <button
              type="button"
              className="linkbtn"
              aria-expanded={jobsOpen}
              title={jobsOpen ? tr("Collapse") : tr("Expand")}
              onClick={() => {
                const v = !jobsOpen;
                setJobsOpen(v);
                localStorage.setItem("sf.jobsOpen", v ? "1" : "0");
              }}
            >
              {tr("{{v0}} Open positions ({{n}})", { v0: jobsOpen ? "▾" : "▸", n: openCount })}
            </button>
          </h3>
          <span className="mute small">
            {tr("{{v0}} post{{v1}} · {{apps}} applicant{{v3}}", {
              v0: openCount,
              v1: openCount === 1 ? "" : "s",
              apps: openApps,
              v3: openApps === 1 ? "" : "s",
            })}
          </span>
        </div>
        {!jobsOpen ? null : !s.jobs.length ? (
          <p className="mute small" style={{ padding: "0 14px 12px", margin: 0 }}>
            {tr("No open positions.")}
          </p>
        ) : (
          <div className="stack" style={{ gap: 0 }}>
            {[...s.teams, "top" as const, null].map((g) => {
              const tm = g === "top" ? null : g,
                place = (j: JobPost) => s.teams.find((t) => t.id === j.team) ?? (cLevelPost(j) ? "top" : null),
                js = s.jobs.filter((j) => place(j) === g);
              if (!js.length) return null;
              const apps = js.reduce((n, j) => n + j.apps.length, 0);
              return (
                <section key={tm?.id ?? (g ? "top" : "none")} className="jobs-group">
                  <div
                    className="row between jobs-group-head"
                    style={{ borderBottom: `2px solid ${tm?.color ?? "var(--line)"}`, padding: "10px 14px 4px" }}
                  >
                    <h3 style={{ margin: 0 }}>{tm ? teamLabel(tm) : g ? tr("Leadership") : tr("No team")}</h3>
                    <span className="small mute">
                      {tr("{{v0}} open position{{v1}} · {{apps}} applicant{{v3}} · {{v4}}", {
                        v0: js.reduce((q, j) => q + (j.count ?? 1), 0),
                        v1: js.reduce((q, j) => q + (j.count ?? 1), 0) === 1 ? "" : "s",
                        apps,
                        v3: apps === 1 ? "" : "s",
                        v4: tm
                          ? tr("{{length}} people now", { length: tm.members.length })
                          : g
                            ? tr("they lead a department, outside the teams")
                            : tr("pick a team when you hire"),
                      })}
                    </span>
                  </div>
                  {s.delegate.hiring &&
                    (() => {
                      const mine = js.filter((j) => !hiring(s).deciders[j.id]);
                      const ts = [
                        ...new Set(
                          mine.map((j) => {
                            const t = s.teams.find((x) => x.id === j.team);
                            return t ? teamLabel(t) : g ? tr("Leadership") : tr("no team");
                          }),
                        ),
                      ];
                      return mine.length ? (
                        <div className="alert warn" style={{ margin: "8px 14px 0" }}>
                          <div>
                            <b>{tr("{{length}} post{{v1}} still with you", { length: mine.length, v1: mine.length === 1 ? "" : "s" })}</b>
                            <p>
                              {g
                                ? tr(
                                    "C-level jobs are yours to fill until you hire a CEO. Pick the applicants yourself, or hand the post to a recruiter.",
                                  )
                                : `${tr("No team lead to hire for")} ${ts.join(", ")}${tr(
                                    ". Pick the applicants yourself, hand the post to a recruiter, or promote a lead (Team → Top performers or the org chart's suggested leads).",
                                  )}`}
                            </p>
                          </div>
                        </div>
                      ) : null;
                    })()}
                  <div className="scroll">
                    <table className="table jobs-table">
                      <thead>
                        <tr>
                          <th>{tr("Role")}</th>
                          <th>{tr("Team")}</th>
                          <th>{tr("Level")}</th>
                          <th>{tr("Location")}</th>
                          <th className="r">{tr("Salary")}</th>
                          <th className="r">{tr("Applicants")}</th>
                          <th className="r">{tr("Posted")}</th>
                          <th>{tr("Plan")}</th>
                          <th>{tr("Actions")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {js.map((j) => {
                          const plan = jobPlanInfo(
                              s,
                              j,
                              stale.some((x) => x.id === j.id),
                            ),
                            team = s.teams.find((t) => t.id === j.team),
                            level = j.mgr ? (MG[j.lvl] ?? MG[TOP_MGR]) : LV[j.lvl];
                          return (
                            <tr key={j.id}>
                              <td data-label={tr("Role")}>
                                <button type="button" className="linkbtn" aria-haspopup="dialog" onClick={() => setOpenJobId(j.id)}>
                                  {postTitle(j.role, j.lvl, j.mgr)}
                                </button>
                                {(j.count ?? 1) > 1 && <span className="mute"> ×{j.count}</span>}
                                {(j.count ?? 1) > 1 && (
                                  <div className="tiny dim">{tr("· {{count}} still to hire", { count: j.count })}</div>
                                )}
                                {j.lang && <div className="tiny dim">{tr("Must know {{tool}}", { tool: j.lang })}</div>}
                              </td>
                              <td data-label={tr("Team")}>{team ? teamLabel(team) : cLevelPost(j) ? tr("Leadership") : tr("No team")}</td>
                              <td data-label={tr("Level")}>{level}</td>
                              <td data-label={tr("Location")}>{jobPlace(s, j)}</td>
                              <td data-label={tr("Salary")} className="r num">
                                {fmt$(j.sal)}
                                <span className="mute">/mo</span>
                              </td>
                              <td data-label={tr("Applicants")} className="r num">
                                {j.apps.length}
                              </td>
                              <td data-label={tr("Posted")} className="r">
                                {tr("{{v0}} days ago", { v0: Math.max(0, s.day - j.posted) })}
                              </td>
                              <td data-label={tr("Plan")} className={"job-plan " + (plan?.cls ?? "")} title={plan?.title}>
                                {plan?.text ?? "—"}
                              </td>
                              <td data-label={tr("Actions")}>
                                <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                                  <button
                                    type="button"
                                    className="btn sm primary"
                                    aria-haspopup="dialog"
                                    onClick={() => setOpenJobId(j.id)}
                                  >
                                    {tr("Open")}
                                  </button>
                                  <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "closeJob", id: j.id })}>
                                    {tr("Close")}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>
      {openJob && (
        <CardModal title={postTitle(openJob.role, openJob.lvl, openJob.mgr)} close={() => setOpenJobId(null)} wide>
          <JobDetail s={s} j={openJob} />
        </CardModal>
      )}{" "}
    </div>
  );
}

function Schedule({ s }: { s: GameState }) {
  const rows = paces(s).map((x) => ({ dk: x.days, h: x.hours, F: x.fatigue, e: x.output, out: x.week }));
  return (
    <div className="grid g2">
      <div className="card stack">
        <h3>{tr("Work schedule")}</h3>
        <div className="lbl">{tr("Days")}</div>
        <div className="seg">
          {(Object.keys(SCHED_DAYS) as (keyof typeof SCHED_DAYS)[]).map((k) => (
            <button key={k} aria-pressed={s.sched.days === k} onClick={() => dispatch({ t: "sched", days: k })}>
              {tx(SCHED_DAYS[k].l)}
            </button>
          ))}
        </div>
        <div className="lbl">{tr("Hours a day")}</div>
        <div className="seg">
          {[6, 8, 10, 12].map((h) => (
            <button key={h} aria-pressed={s.sched.hours === h} onClick={() => dispatch({ t: "sched", hours: h })}>
              {h} h
            </button>
          ))}
        </div>
        <label className="row small">
          <input type="checkbox" checked={s.sched.ffw} onChange={(e) => dispatch({ t: "sched", ffw: e.target.checked })} />
          {tr("Fast-forward nights and weekends (4×)")}
        </label>
        <div className="lbl">{tr("Your holidays")}</div>
        <div className="row">
          <DaysOff s={s} />
          <span className="dim small">
            {tr("Fatigue {{v0}} · rest brings it down fast", {
              v0: Math.round((s.people.find((p) => p.founder) ?? s.people[0]).fatigue),
            })}
          </span>
        </div>
        <p className="mute small">
          {tr("Past a sustainable load (fatigue {{SUSTAIN}}), every hour produces less, people get sick, and morale drops.", { SUSTAIN })}
        </p>
      </div>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Schedule")}</th>
              <th className="r">{tr("h/week")}</th>
              <th className="r">{tr("Fatigue")}</th>
              <th className="r">{tr("Efficiency")}</th>
              <th className="r">{tr("Output")}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.dk + r.h} style={r.dk === s.sched.days && r.h === s.sched.hours ? { background: "var(--panel2)" } : undefined}>
                <td className="small">
                  {tx(SCHED_DAYS[r.dk].l)} · {r.h} h
                </td>
                <td className="r num">{SCHED_DAYS[r.dk].d.length * r.h}</td>
                <td className={"r num " + (r.F > 70 ? "bad" : r.F > SUSTAIN ? "warn" : "")}>{r.F.toFixed(0)}</td>
                <td className="r num">{Math.round(r.e * 100)}%</td>
                <td className="r num">{Math.round(r.out * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
    </div>
  );
}

function TeamPulse({ s, go }: { s: GameState; go: (tab: string) => void }) {
  const care = peopleCare(s);
  const risk = care.items.filter((x) => x.risk >= 0.3),
    under = care.items.filter((x) => raiseIn(x.fixes)),
    leaving = s.people.filter((p) => p.notice),
    openRoles = s.jobs.reduce((n, j) => n + (j.count ?? 1), 0),
    morale = Math.round(care.morale);
  if (!s.people.length) return null;
  return (
    <section className="card stack team-pulse" style={{ gap: 10 }} data-team-pulse="">
      <div className="cardh" style={{ marginBottom: 0 }}>
        <div>
          <h3>{tr("Team pulse")}</h3>
          <span className="small mute">{tr("What needs you first.")}</span>
        </div>
      </div>
      <div className="kpis">
        <Kpi l={tr("People")} v={`${s.people.length}`} sub={tr("{{n}} on the payroll", { n: s.people.filter((p) => !p.founder).length })} />
        <Kpi l={tr("At risk")} v={`${risk.length}`} sub={tr("30% or more in 12 months")} c={risk.length ? "var(--bad)" : undefined} />
        <Kpi
          l={tr("Open roles")}
          v={`${openRoles}`}
          sub={s.inbound.length ? tr("{{n}} wrote to you", { n: s.inbound.length }) : tr("No candidates waiting")}
        />
        <Kpi l={tr("Morale")} v={`${morale}%`} c={morale < 55 ? "var(--bad)" : morale < 65 ? "var(--warn)" : "var(--good)"} />
      </div>
      <div className="grid g2" style={{ alignItems: "start" }}>
        <div className="stack" style={{ gap: 6 }}>
          <div className="row between">
            <b className="small">{tr("At risk")}</b>
            {risk.length > 0 && (
              <button type="button" className="btn sm ghost" onClick={() => go("care")}>
                {tr("Open People care")}
              </button>
            )}
          </div>
          {risk.length ? (
            risk.slice(0, 4).map(({ p, risk: r, why }) => (
              <div key={p.id} className="row between small" style={{ gap: 8 }}>
                <span className="row" style={{ gap: 8, minWidth: 0, flexWrap: "nowrap" }}>
                  <Av p={p} />
                  <span style={{ minWidth: 0 }}>
                    <b>{tx(p.name)}</b> <span className="mute">· {titleOf(p)}</span>
                    <span className="dim tiny" style={{ display: "block" }}>
                      {why.slice(0, 2).map(say).join(" · ")}
                    </span>
                  </span>
                </span>
                <span className="row" style={{ gap: 6, flexWrap: "nowrap" }}>
                  <b className="num warn">{Math.round(r * 100)}%</b>
                  <button type="button" className="btn sm" onClick={() => openPerson(p.id)}>
                    {tr("Card")}
                  </button>
                </span>
              </div>
            ))
          ) : (
            <span className="small good">{tr("No one is at high risk right now.")}</span>
          )}
        </div>
        <div className="stack" style={{ gap: 6 }}>
          <b className="small">{tr("Leaving")}</b>
          {leaving.length ? (
            leaving.slice(0, 4).map((p) => (
              <div key={p.id} className="row between small" style={{ gap: 8 }}>
                <span className="row" style={{ gap: 8, minWidth: 0, flexWrap: "nowrap" }}>
                  <Av p={p} />
                  <span>
                    <b>{tx(p.name)}</b> <span className="mute">· {titleOf(p)}</span>
                  </span>
                </span>
                <button type="button" className="btn sm" onClick={() => openPerson(p.id)}>
                  {tr("Card")}
                </button>
              </div>
            ))
          ) : (
            <span className="small mute">{tr("Nobody has handed in notice.")}</span>
          )}
          <div className="row between small" style={{ gap: 8, marginTop: 4 }}>
            <span>
              <b>{tr("Open roles")}</b> <span className="mute">{openRoles ? tr("{{n}} open", { n: openRoles }) : tr("none")}</span>
            </span>
            <button type="button" className="btn sm" onClick={() => go("hiring")}>
              {tr("Open hiring")}
            </button>
          </div>
          {under.length > 0 && (
            <div className="row between small" style={{ gap: 8 }}>
              <span>
                <b>{tr("Underpaid")}</b> <span className="mute">{tr("{{n}} paid under market", { n: under.length })}</span>
              </span>
              <button type="button" className="btn sm" onClick={() => go("care")}>
                {tr("Open People care")}
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

export function Team({ s }: Props) {
  type TeamTab =
    "people" | "teams" | "orgchart" | "orgs" | "care" | "stars" | "hiring" | "market" | "calendar" | "schedule" | "roles" | "leavers";
  const ALL: TeamTab[] = [
    "people",
    "hiring",
    "teams",
    "orgchart",
    "orgs",
    "care",
    "stars",
    "roles",
    "leavers",
    "calendar",
    "schedule",
    "market",
  ];
  const [raw, setTab] = useDeepTab<TeamTab>("team", "people");
  const disabled: Partial<Record<TeamTab, string>> = {};
  if (!s.company) for (const k of ALL) if (!["people", "market", "roles"].includes(k)) disabled[k] = tr("Register a company first");
  const tab = (ALL.includes(raw) && !disabled[raw] ? raw : "people") as TeamTab;
  const [view, setView] = useState<"list" | "cards">("list");
  const payroll = s.people.reduce((a, p) => a + p.salary, 0);
  return (
    <>
      <div className="head">
        <div>
          <h1>{tr("Team")}</h1>
          <p>
            {tr(
              "{{length}} {{v1}} · payroll {{v2}}/month. As you grow you need more than engineers: someone to answer customers, someone to bring users, someone to sell.",
              { length: s.people.length, v1: s.people.length === 1 ? tr("person") : tr("people"), v2: fmt$(payroll) },
            )}
          </p>
        </div>
      </div>
      <Tabs
        groups={[
          [tr("Your people"), 4],
          [tr("Hiring"), 3],
          [tr("Structure"), 3],
          [tr("Time"), 2],
        ]}
        tabs={[
          ["people", tr("People")],
          [
            "care",
            tr("People care{{v0}}", {
              v0: (() => {
                const n = peopleCare(s).items.filter((x) => x.risk >= 0.3).length;
                return n ? ` (${n})` : "";
              })(),
            }),
          ],
          ["stars", tr("Top performers")],
          ["leavers", tr("Leavers{{v0}}", { v0: s.exits?.length ? ` (${s.exits.length})` : "" })],
          ["hiring", tr("Hiring{{v0}}", { v0: s.inbound.length ? ` (${s.inbound.length})` : "" })],
          ["roles", tr("Roles")],
          ["market", tr("Job market")],
          ["teams", tr("Teams ({{length}})", { length: s.teams.length })],
          ["orgchart", tr("Org chart")],
          ["orgs", tr("Organization")],
          ["calendar", tr("Calendar")],
          ["schedule", tr("Schedule")],
        ]}
        cur={tab}
        set={(v) => setTab(v as TeamTab)}
        disabled={disabled}
      />
      {tab === "people" && (
        <div className="stack" style={{ gap: 14 }}>
          <TeamPulse s={s} go={(v) => setTab(v as TeamTab)} />
          <div className="stack" style={{ gap: 10 }}>
            <div className="row between">
              <span className="dim small">{tr("Click anyone to open their card.")}</span>
              <div className="seg" role="group" aria-label={tr("View")}>
                <button aria-pressed={view === "list"} onClick={() => setView("list")}>
                  {tr("List")}
                </button>
                <button aria-pressed={view === "cards"} onClick={() => setView("cards")}>
                  {tr("Cards")}
                </button>
              </div>
            </div>
            {view === "list" ? <PeopleList s={s} /> : <People s={s} />}
          </div>
        </div>
      )}
      {tab === "teams" && <Teams s={s} />}
      {tab === "care" && <PeopleCare s={s} />}
      {tab === "stars" && <TopPerformers s={s} />}
      {tab === "orgchart" && <OrgChart s={s} />}
      {tab === "orgs" && (
        <div className="stack" style={{ gap: 14 }}>
          <LeadSuggestions s={s} />
          <div className="grid g2" style={{ alignItems: "start" }}>
            <Orgs s={s} />
            <OrgHow />
          </div>
        </div>
      )}
      {tab === "hiring" && <Hiring s={s} />}
      {tab === "market" && <JobMarket s={s} />}
      {tab === "calendar" && <TeamCalendar s={s} />}
      {tab === "roles" && <Roles s={s} />}
      {tab === "leavers" && <Leavers s={s} />}
      {tab === "schedule" && <Schedule s={s} />}
    </>
  );
}

/** Pros and cons of each way of working, side by side; the chosen one is highlighted. */
function WorkModes({ cur, yr, pick }: { cur: JobPost["remote"]; yr: number; pick: (m: JobPost["remote"]) => void }) {
  const rows: [string, string, string, string][] = [
    [tr("Desk"), tr("One each"), tr("Half: two share a desk"), tr("None: hire even when the office is full")],
    [
      tr("Applicants"),
      tr("Mostly local"),
      tr("Local and from further away, ×1.2"),
      yr >= 2020 ? tr("From anywhere, ×3") : tr("From anywhere, ×1.6 (×3 after 2020)"),
    ],
    [tr("Pay"), tr("Local market rate"), tr("Local market rate"), tr("Their country's rate: often much cheaper")],
    [
      tr("Employer taxes"),
      tr("Office country's social security"),
      tr("Office country's social security"),
      tr("None if they live abroad: they invoice you as contractors"),
    ],
    [tr("Quitting"), tr("Normal"), tr("A third less often"), tr("A third less often")],
    [tr("Learning"), tr("Full benefit from mentors and seniors"), "¾ of it", tr("Half: less feedback at a distance")],
    [tr("Office morale"), tr("Full bonus from a good office"), tr("Half"), tr("None")],
  ];
  const col = (m: JobPost["remote"]) => ({
    background: cur === m ? "color-mix(in srgb, var(--acc) 12%, transparent)" : undefined,
    cursor: "pointer",
  });
  return (
    <SortableTable className="table small" style={{ margin: 0 }}>
      <thead>
        <tr>
          <th>{tr("Feature")}</th>
          {(["onsite", "hybrid", "remote"] as const).map((m) => (
            <th key={m} style={col(m)}>
              {{ onsite: tr("On-site"), hybrid: tr("Hybrid"), remote: tr("Remote") }[m]}
              {cur === m ? " ✓" : ""}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        <tr data-fixed>
          <td>{tr("Mode")}</td>
          {(["onsite", "hybrid", "remote"] as const).map((m) => (
            <td key={m}>
              <button type="button" className="btn sm" aria-pressed={cur === m} onClick={() => pick(m)}>
                {{ onsite: tr("On-site"), hybrid: tr("Hybrid"), remote: tr("Remote") }[m]}
              </button>
            </td>
          ))}
        </tr>
        {rows.map(([l, a, b, c]) => (
          <tr key={l}>
            <td className="mute">{l}</td>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: a click on a column picks it; the Mode buttons above are the keyboard way */}
            <td style={col("onsite")} onClick={() => pick("onsite")}>
              {a}
            </td>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above */}
            <td style={col("hybrid")} onClick={() => pick("hybrid")}>
              {b}
            </td>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: as above */}
            <td style={col("remote")} onClick={() => pick("remote")}>
              {c}
            </td>
          </tr>
        ))}
      </tbody>
    </SortableTable>
  );
}

/** [#227] the skills each duty needs, to judge a team's gaps (no duties: a general squad) */
const DUTY_SKILLS: Record<string, string[]> = {
  build: ["prog", "test", "design", "db"],
  product: ["design", "sales"],
  support: ["serv"],
  growth: ["sales", "mkt"],
  ops: ["ops", "db"],
  sre: ["rel", "ops"],
  security: ["sec"],
  clients: ["prog", "test", "design", "sales"],
  finance: ["fin"],
  people: ["mgmt"],
  legal: ["law"],
};
const GENERAL_SKILLS = ["prog", "test", "design", "ops", "serv", "sales", "mkt"];
/** heat step of a skill value: the role map's sequential steps (0–14 · 15–34 · 35–54 · 55–74 · 75+) */
const heatStep = (v: number) => (v >= 75 ? 4 : v >= 55 ? 3 : v >= 35 ? 2 : v >= 15 ? 1 : 0);

/** Side-by-side skills of a team's members: who is strongest at what, and where the team is thin. */
function TeamSkills({ ms, duties }: { ms: Person[]; duties?: string[] }) {
  const cols = skillsOf(ms[0] ?? { sk: [0, 0, 0, 0] }).map(
    (x) => [x.l, (p: Person) => skillsOf(p).find((y) => y.k === x.k)!.v, x.k] as const,
  );
  const best = cols.map(([, f]) => Math.max(...ms.map(f)));
  const cell = (v: number, top: boolean, who?: string, skill?: string) => (
    <td
      data-sort={v}
      className={"skcell h" + heatStep(v)}
      title={
        top && who ? tr("{{who}}: the team's best at {{skill}} ({{v}})", { who, skill: skill!, v: Math.round(v) }) : String(Math.round(v))
      }
    >
      <span className="num" style={{ fontWeight: top ? 700 : 400 }}>
        {Math.round(v)}
        {top ? "▲" : ""}
      </span>
    </td>
  );
  // the team's strengths and gaps among the skills its duties need: the best member's level in each
  const need = new Set(duties?.length ? duties.flatMap((d) => DUTY_SKILLS[d] ?? []) : GENERAL_SKILLS),
    scored = cols.map(([l, , k], i) => ({ l, k, v: best[i] })).filter((x) => need.has(x.k));
  const strong = scored.filter((x) => x.v >= 55).sort((a, b) => b.v - a.v),
    weak = scored.filter((x) => x.v < 35).sort((a, b) => a.v - b.v);
  const list = (xs: typeof scored) => xs.map((x) => `${x.l} (${Math.round(x.v)})`).join(", ");
  return (
    <details open={ms.length <= 6}>
      <summary className="lbl" style={{ cursor: "pointer" }}>
        {tr("Skills compared")}
      </summary>
      <SortableTable
        className="skheat"
        style={{ width: "100%", borderCollapse: "separate", borderSpacing: 2, tableLayout: "fixed", marginTop: 4 }}
      >
        <thead>
          <tr>
            <th style={{ width: "22%" }}>{tr("Person")}</th>
            <th className="dim tiny" style={{ width: "13%", fontWeight: 500, textAlign: "left" }}>
              {tr("Level")}
            </th>
            {cols.map(([l, , k]) => (
              <th
                key={l}
                className={"dim tiny vhead" + (need.has(k) ? " sk-need" : "")}
                style={{ fontWeight: 500, textAlign: "left", padding: "0 4px" }}
              >
                {l}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ms.map((p) => (
            <tr key={p.id}>
              <td className="small" style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                <button
                  className="linkish"
                  style={{ background: "none", border: 0, padding: 0, color: "inherit", cursor: "pointer" }}
                  onClick={() => openPerson(p.id)}
                >
                  {p.founder ? tr("You") : p.name.split(" ")[0]}
                </button>
              </td>
              <td className="tiny" title={p.founder ? tr("Founder") : titleOf(p)}>
                <span className={"pill " + (p.level >= 3 ? "info" : p.level >= 2 ? "good" : "")} style={{ padding: "0 6px" }}>
                  {p.founder
                    ? tr("Founder")
                    : p.internUntil != null
                      ? tr("Intern")
                      : p.track === "mgr" && p.level >= 3
                        ? p.level >= TOP_MGR
                          ? tr("Exec")
                          : p.level >= 4
                            ? tr("Mgr")
                            : tr("Lead")
                        : LV[p.level]}
                </span>
              </td>
              {cols.map(([l, f], i) => (
                <Fragment key={l}>
                  {cell(f(p), ms.length > 1 && f(p) === best[i] && f(p) > 0, p.founder ? tr("You") : p.name.split(" ")[0], l)}
                </Fragment>
              ))}
            </tr>
          ))}
          {ms.length > 1 && (
            <tr data-fixed>
              <td className="small mute">{tr("Average")}</td>
              <td />
              {cols.map(([l, f]) => (
                <Fragment key={l}>{cell(ms.reduce((a, p) => a + f(p), 0) / ms.length, false)}</Fragment>
              ))}
            </tr>
          )}
        </tbody>
      </SortableTable>
      <div className="row small skheat" style={{ gap: 4, flexWrap: "wrap", marginTop: 4 }} role="note">
        <span className="mute">{tr("Darker = stronger:")}</span>
        {(
          [
            [0, "0–14"],
            [1, "15–34"],
            [2, "35–54"],
            [3, "55–74"],
            [4, "75+"],
          ] as const
        ).map(([h, l]) => (
          <span key={h} className={"skcell h" + h} style={{ padding: "0 6px", borderRadius: 3 }}>
            {l}
          </span>
        ))}
        <span className="mute">{tr("▲ the team's best at it. Bold headings: skills this team's duties need.")}</span>
      </div>
      <div className="small" style={{ marginTop: 4 }}>
        {strong.length > 0 && (
          <div>
            <b>{tr("Strongest:")}</b> {list(strong)}
          </div>
        )}
        {weak.length > 0 ? (
          <div>
            <b>{tr("Gaps to hire or train for:")}</b> {list(weak)}
          </div>
        ) : (
          <div className="mute">{tr("No gaps in the skills this team's duties need.")}</div>
        )}
      </div>
    </details>
  );
}

export function TeamCard({ s, t }: { s: GameState; t: TeamT }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ms = t.members.map((id) => s.people.find((p) => p.id === id)!).filter(Boolean),
    state = teamState(s, t.id),
    extra = state.managers.filter((m) => m.id !== state.lead),
    leadPerson = state.lead ? s.people.find((p) => p.id === state.lead) : undefined;
  const canDelete = !t.sub || s.teams.filter((x) => x.sub === t.sub).length > 1;
  return (
    <div className="card stack" style={{ boxShadow: "none", border: 0, padding: 0 }}>
      <div className="row between">
        <input
          key={t.id + ":" + t.name}
          type="text"
          aria-label={tr("Team name")}
          defaultValue={teamLabel(t)}
          onBlur={(e) => {
            if (e.target.value.trim() !== teamLabel(t)) dispatch({ t: "renameTeam", id: t.id, name: e.target.value });
          }}
          style={{ fontWeight: 700, maxWidth: 220, borderColor: "transparent", background: "none", paddingLeft: 0 }}
        />
        <span className="dim tiny">{ms.length ? tr("overhead ×{{v0}}", { v0: state.overhead.toFixed(2) }) : ""}</span>
      </div>
      {t.sub && s.subs?.find((sub) => sub.id === t.sub) ? (
        <span className="small mute">
          {tr("Outsourcing subsidiary: {{name}}", { name: tx(s.subs.find((sub) => sub.id === t.sub)!.name) })}
        </span>
      ) : null}
      {!t.manual && t.alloc.length > 0 && !state.back && (
        <span
          className="dim tiny"
          title={tr("How often the split of work is re-tuned to what's waiting. New or finished work is split at once.")}
        >
          {tr("Work balanced by {{l}}", { l: say(state.tuned) })}
        </span>
      )}
      <div className="row" style={{ gap: 6 }}>
        {ms.map((p) => (
          <span key={p.id} className={"pill" + (p.id === state.lead ? " lead-pill" : "")} style={{ paddingLeft: 3 }}>
            {p.id === state.lead ? <LeadAv p={p} /> : <Av p={p} />}
            {p.founder ? tr("You") : p.name.split(" ")[0]} · {p.founder ? tr("Founder") : titleOf(p)}
          </span>
        ))}
        {!ms.length && <span className="mute small">{tr("No members. Move people here from People.")}</span>}
      </div>
      {extra.length > 0 && (
        <div className="alert warn small manager-warning" data-extra-managers="">
          <div className="stack" style={{ gap: 4 }}>
            <b>{tr("More than one manager on this team")}</b>
            {leadPerson && <span>{tr("{{name}} is the active lead. Only the lead runs the team.", { name: leadPerson.name })}</span>}
            {extra.map((m) => {
              const p = s.people.find((x) => x.id === m.id);
              return p ? (
                <span key={m.id}>
                  {tr("{{name}} is an extra manager: {{pct}}% of their time is spent leading.", {
                    name: p.name,
                    pct: Math.round(m.share * 100),
                  })}
                </span>
              ) : null;
            })}
          </div>
        </div>
      )}
      <AddMember s={s} t={t} />
      {ms.length > 0 && <TeamSkills ms={ms} duties={t.duties} />}
      <DutyPicker s={s} t={t} />
      <div className="lbl">{tr("Works on")}</div>
      {state.back ? (
        <span className="small mute">
          {tr("The whole company:")}{" "}
          {t
            .duties!.map((d) =>
              d === "finance"
                ? tr("books, budgets, collections and the property desk")
                : tr("recruiting, onboarding, reviews and holidays"),
            )
            .join("; ")}
          .{" "}
          {t.members.some((id) => {
            const p = s.people.find((x) => x.id === id);
            return p && !["finance", "people"].includes(roleOf(p.role).d);
          }) ? (
            <span className="warn">{tr("Others in this team have no product work here.")}</span>
          ) : null}
        </span>
      ) : (
        <AllocEditor s={s} t={t} />
      )}
      {(() => {
        const f = teamWork(s, t.id)!;
        return f.committed > 0 ? (
          <span className="small mute">
            {tr("{{v0}}% of the team's time is on client work; free again in ≈{{days}} days.", {
              v0: Math.round(f.committed * 100),
              days: f.free,
            })}
          </span>
        ) : null;
      })()}
      {(() => {
        const nd = teamNeeds(s, t);
        return nd.length ? (
          <div className="stack" style={{ gap: 4 }}>
            <div className="lbl">{tr("Gaps on this team")}</div>
            {nd.slice(0, 3).map((n) => (
              <div key={n.role} className="small">
                <b>{roleOf(n.role).l}</b> <span className="mute">· {say(n.why)}</span>
              </div>
            ))}
          </div>
        ) : null;
      })()}
      {canDelete && (
        <div className="stack" style={{ gap: 6 }}>
          {confirmDelete && (
            <div className="callout warn small">
              {ms.length ? tr("Members move to No team and sit idle until you assign them to a team.") : tr("This team is empty.")}
            </div>
          )}
          <div className="row" style={{ gap: 4 }}>
            <button
              type="button"
              className={"btn sm " + (confirmDelete ? "danger" : "ghost")}
              onClick={() => {
                if (confirmDelete) {
                  dispatch({ t: "deleteTeam", id: t.id });
                  setConfirmDelete(false);
                } else setConfirmDelete(true);
              }}
            >
              {confirmDelete ? tr("Confirm delete") : tr("Delete team")}
            </button>
            {confirmDelete && (
              <button type="button" className="btn sm ghost" onClick={() => setConfirmDelete(false)}>
                {tr("Cancel")}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Teams as a list: click a row to open the full card. */
function TeamList({ s }: { s: GameState }) {
  const [open, setOpen] = useState("");
  const t = s.teams.find((x) => x.id === open);
  return (
    <>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Team")}</th>
              <th>{tr("People")}</th>
              <th>{tr("Responsible for")}</th>
              <th>{tr("Works on")}</th>
              <th className="r">{tr("Mode")}</th>
              <th>{tr("Gaps")}</th>
            </tr>
          </thead>
          <tbody>
            {s.teams.map((x) => {
              const ms = x.members.map((id) => s.people.find((p) => p.id === id)).filter(Boolean) as Person[],
                tot = x.alloc.reduce((a, q) => a + q.share, 0) || 1,
                nd = teamNeeds(s, x),
                st = teamState(s, x.id),
                leadP = ms.find((p) => p.id === st.lead),
                shownMs =
                  leadP && !ms.slice(0, 8).some((p) => p.id === leadP.id)
                    ? [leadP, ...ms.filter((p) => p.id !== leadP.id).slice(0, 7)]
                    : ms.slice(0, 8);
              return (
                <tr
                  key={x.id}
                  style={{ cursor: "pointer" }}
                  tabIndex={0}
                  onClick={() => setOpen(x.id)}
                  onKeyDown={(e) => e.key === "Enter" && setOpen(x.id)}
                >
                  <td style={{ whiteSpace: "nowrap" }}>
                    <b style={{ borderLeft: `4px solid ${x.color ?? "var(--line)"}`, paddingLeft: 8 }}>{tx(x.name)}</b>
                    {x.sub && s.subs?.find((sub) => sub.id === x.sub) ? (
                      <div className="tiny mute">
                        {tr("Outsourcing: {{name}}", { name: tx(s.subs.find((sub) => sub.id === x.sub)!.name) })}
                      </div>
                    ) : null}
                    {st.managers.length > 1 && <div className="tiny warn">{tr("More than one manager")}</div>}
                  </td>
                  <td>
                    <div className="row" style={{ gap: 2, flexWrap: "nowrap" }}>
                      {shownMs.map((p) => (
                        <span
                          key={p.id}
                          title={`${p.founder ? tr("You") : p.name} · ${p.founder ? tr("Founder") : titleOf(p)}${p.id === st.lead ? ` · ${tr("Lead")}` : ""}`}
                        >
                          {p.id === st.lead ? <LeadAv p={p} /> : <Av p={p} />}
                        </span>
                      ))}
                      {ms.length > shownMs.length && <span className="dim small">+{ms.length - shownMs.length}</span>}
                      {!ms.length && <span className="warn small">{tr("nobody")}</span>}
                    </div>
                  </td>
                  <td className="small">
                    {x.duties?.length ? (
                      x.duties.map((d) => tr(DUTIES.find((v) => v.id === d)?.l ?? d)).join(", ")
                    ) : (
                      <span className="dim">{tr("Everything")}</span>
                    )}
                  </td>
                  <td className="small">
                    {teamState(s, x.id).back ? (
                      <span className="mute">{tr("The whole company")}</span>
                    ) : x.alloc.length ? (
                      x.alloc
                        .slice()
                        .sort((a, b) => b.share - a.share)
                        .slice(0, 3)
                        .map(
                          (a) =>
                            `${targetName(s, a.target)}${a.target.kind === "product" && s.products.find((p) => p.id === (a.target as { id: string }).id)?.frozen != null ? " ❄" : ""} ${Math.round((a.share / tot) * 100)}%`,
                        )
                        .join(" · ") + (x.alloc.length > 3 ? ` +${x.alloc.length - 3}` : "")
                    ) : (
                      <span className="warn">{tr("nothing: idle")}</span>
                    )}
                  </td>
                  <td className="r small mute">
                    {x.manual ? tr("Fixed %") : tr("Workload")}
                    {x.keep ? tr(" · keeps {{v0}}%", { v0: Math.round(x.keep * 100) }) : ""}
                  </td>
                  <td className="small">
                    {nd.length ? (
                      <span className="warn">
                        {nd
                          .slice(0, 2)
                          .map((n) => roleOf(n.role).l)
                          .join(", ")}
                      </span>
                    ) : (
                      <span className="dim">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </SortableTable>
      </div>
      {t && (
        <CardModal title={teamLabel(t)} close={() => setOpen("")}>
          <TeamCard s={s} t={t} />
        </CardModal>
      )}
    </>
  );
}

/** [M120] What the teams ask for, not yet posted: post one, a team's, or all of it at once. */
function TeamAsks({ s }: { s: GameState }) {
  const asks = teamAsks(s),
    [msg, setMsg] = useState("");
  if (!asks.length) return null;
  const total = asks.reduce((a, x) => a + x.n, 0),
    byTeam = new Map<string, typeof asks>();
  for (const x of asks) byTeam.set(x.team, [...(byTeam.get(x.team) ?? []), x]);
  const go = (a: { team?: string; role?: string }) => setMsg(dispatch({ t: "postAsks", ...a } as never) || "");
  return (
    <div className="card stack team-asks" style={{ gap: 8 }}>
      <div className="cardh">
        <div>
          <h3>{tr("Your teams ask for {{total}} {{v1}}", { total, v1: total === 1 ? tr("person") : tr("people") })}</h3>
          <span className="small mute">
            {tr("Not posted yet. Posts go up at the market salary, hybrid (remote if no office has a desk).{{v0}}", {
              v0: s.delegate.headcount
                ? tr(" Team leads post their team's asks every week; the rest is yours.")
                : tr(" Delegate headcount requests (Team → Teams) and team leads post these weekly."),
            })}
          </span>
        </div>
        <button className="btn primary sm" onClick={() => go({})}>
          {tr("Post all ({{total}})", { total })}
        </button>
      </div>
      {s.teams
        .flatMap((t) => {
          const xs = byTeam.get(t.id);
          return xs ? [{ t, xs, lead: person(s, teamState(s, t.id).lead ?? "") }] : [];
        })
        .map(({ t, xs, lead }) => (
          <div key={t.id} className="gitem stack" style={{ gap: 4 }}>
            <div className="row between small">
              <b>{teamLabel(t)}</b>
              {xs.length > 1 && (
                <button className="btn sm ghost" onClick={() => go({ team: t.id })}>
                  {tr("Post this team's ({{v0}})", { v0: xs.reduce((a, x) => a + x.n, 0) })}
                </button>
              )}
            </div>
            {!lead &&
              (() => {
                const open = s.jobs.find((j) => j.team === t.id && j.mgr);
                // the lead to hire: the team's most common role, as a Team Lead (level 3)
                const cnt = new Map<string, number>();
                for (const id of t.members) {
                  const p = s.people.find((x) => x.id === id);
                  if (p && !p.founder) cnt.set(p.role, (cnt.get(p.role) ?? 0) + 1);
                }
                const role = ([...cnt.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? xs[0].role) as RoleId;
                return (
                  <div className="alert warn team-ask" style={{ padding: "6px 10px" }}>
                    <div className="small">
                      <b>{tr("{{name}} doesn't have a team lead.", { name: teamLabel(t) })}</b>{" "}
                      {open
                        ? tr("A {{l}} Team Lead post is open ({{length}} applicant{{v2}}); until it's filled, these requests are yours.", {
                            l: roleOf(open.role).l,
                            length: open.apps.length,
                            v2: open.apps.length === 1 ? "" : "s",
                          })
                        : tr("Hire or promote one so the team posts and fills its own jobs; until then you handle them.")}
                    </div>
                    {!open && (
                      <button
                        className="btn sm"
                        onClick={() =>
                          setMsg(
                            dispatch({
                              t: "postJob",
                              role,
                              lvl: 3,
                              mgr: true,
                              auto: true,
                              sal: terms(s, { lvl: 3, remote: "hybrid", role }).pay,
                              remote: "hybrid",
                              lang: "",
                              chan: "board",
                              team: t.id,
                            } as never) || tr("Team Lead post opened for {{name}}.", { name: teamLabel(t) }),
                          )
                        }
                      >
                        {tr("Post a {{l}} Team Lead job", { l: roleOf(role).l })}
                      </button>
                    )}
                  </div>
                );
              })()}
            {xs.map((x) => (
              <div key={x.role} className="row between small" style={{ gap: 8 }}>
                <span>
                  <b>
                    {x.n} × {roleOf(x.role).l}
                  </b>{" "}
                  <span className="mute">· {say(x.why)}</span>
                  {s.delegate.headcount && (
                    <div className={"tiny " + (x.hold ? "warn" : "good")}>
                      {x.hold ? say(x.hold) : tr("{{v0}} posts it at the next weekly round", { v0: lead?.name.split(" ")[0] })}
                    </div>
                  )}
                </span>
                <button className="btn sm" onClick={() => go({ team: x.team, role: x.role })}>
                  {tr("Post")}
                </button>
              </div>
            ))}
          </div>
        ))}
      {msg && (
        <p className="small warn" style={{ margin: 0 }}>
          {msg}
        </p>
      )}
    </div>
  );
}

/** [M120] The Head of People's report: who may leave, why, and what would help. */
function PeopleCare({ s }: { s: GameState }) {
  const r = peopleCare(s),
    [msg, setMsg] = useState(""),
    [all, setAll] = useState(false);
  const xs = all ? r.items : r.items.slice(0, 15),
    head = s.people.find((p) => p.id === r.by),
    who = head ? `${head.name} (${titleOf(head)})` : null;
  const lvl = (x: number) => (x >= 0.5 ? "var(--bad)" : x >= 0.3 ? "var(--warn)" : "var(--mute, #999)");
  const under = r.items.filter((x) => raiseIn(x.fixes));
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card stack" style={{ gap: 6 }}>
        <div className="cardh">
          <div>
            <h3>{tr("Retention report")}</h3>
            <span className="small mute">
              {tr("{{v0}}People who may leave in the next 12 months, why, and what would help.", {
                v0: who
                  ? tr("From {{who}}. ", { who })
                  : tr("Nobody in People yet, so this is your own read. Hire a Head of People to get it from them. "),
              })}
            </span>
          </div>
        </div>
        <div className="kpis">
          <Kpi
            l={tr("Expected to leave in 12 months")}
            v={`${Math.round(r.leavers)}`}
            sub={tr("of {{length}} staff", { length: s.people.filter((p) => !p.founder).length })}
            c={r.leavers / Math.max(1, s.people.length) > 0.15 ? "bad" : undefined}
          />
          <Kpi l={tr("At high risk")} v={`${r.items.filter((x) => x.risk >= 0.5).length}`} sub={tr("50% or more")} />
          <Kpi l={tr("Average morale")} v={`${Math.round(r.morale)}`} />
          <Kpi l={tr("Cost if they go")} v={fmt$(Math.round(r.cost))} sub={tr("≈ 6 months' pay each to replace, × risk")} />
        </div>
        {under.length > 1 && (
          <div className="row" style={{ gap: 8 }}>
            <button
              className="btn sm"
              onClick={() => {
                for (const x of under) {
                  dispatch({ t: "raise", id: x.id, pct: raiseIn(x.fixes)! });
                }
                setMsg(tr("Raised {{v0}} people to market.", { v0: under.length }));
              }}
            >
              {tr("Raise all {{length}} underpaid to market", { length: under.length })}
            </button>
            <span className="tiny mute">
              {tr("+{{v0}}/month", {
                v0: fmt$(Math.round(under.reduce((a, x) => a + x.p.salary * (raiseIn(x.fixes)! / 100), 0))),
              })}
            </span>
          </div>
        )}
        {msg && (
          <p className="small good" style={{ margin: 0 }}>
            {msg}
          </p>
        )}
      </div>
      {!r.items.length ? (
        <div className="card">
          <p className="small mute" style={{ margin: 0 }}>
            {tr("Nobody looks likely to leave. Morale and pay are in good shape.")}
          </p>
        </div>
      ) : (
        <div className="card stack" style={{ gap: 0 }}>
          {xs.map((x) => (
            <div
              key={x.p.id}
              className="row between small"
              style={{ gap: 10, padding: "8px 0", borderTop: "1px solid var(--line)", flexWrap: "wrap" }}
            >
              <div className="row" style={{ gap: 10, minWidth: 0 }}>
                <Av p={x.p} />
                <div style={{ minWidth: 0 }}>
                  <b>{tx(x.p.name)}</b> <span className="mute">· {titleOf(x.p)}</span>
                  <div className="tiny mute">{x.why.map(say).join(" · ") || tr("low morale")}</div>
                </div>
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <b
                  className="num"
                  style={{ color: lvl(x.risk), minWidth: 44, textAlign: "right" }}
                  title={tr("Chance they leave in the next 12 months")}
                >
                  {Math.round(x.risk * 100)}%
                </b>
                {x.fixes.map((f) =>
                  f.act?.t === "raise" ? (
                    <RaiseButton key={f.kind} s={s} id={x.id} pct={f.act.pct} label={say(f.l)} />
                  ) : (
                    <button
                      key={f.kind}
                      className={"btn sm" + (f.kind === "card" ? " ghost" : "")}
                      onClick={() => {
                        if (f.kind === "perks") openDeep("company", { company: "perks" });
                        else if (f.kind === "card") openPerson(x.p.id);
                        else
                          setMsg(dispatch(f.act as never) || tr("{{v0}}: done for {{v1}}.", { v0: say(f.l), v1: x.p.name.split(" ")[0] }));
                      }}
                    >
                      {say(f.l)}
                    </button>
                  ),
                )}
              </div>
            </div>
          ))}
          {r.items.length > 15 && (
            <button className="btn sm ghost" style={{ marginTop: 6 }} onClick={() => setAll(!all)}>
              {all ? tr("Show fewer") : tr("Show all {{length}}", { length: r.items.length })}
            </button>
          )}
        </div>
      )}
      <p className="tiny dim" style={{ margin: 0 }}>
        {tr(
          "Risk = 1 − (1 − monthly quit chance)^12. The monthly chance rises steeply as morale drops, and with pay under 90% of market, a promotion overdue by 2 months, a refused promotion, or the first two years after an acquisition. Hybrid and remote work cut it by a third.",
        )}
      </p>
    </div>
  );
}

const DEPT_L: Record<string, string> = perLang(() => ({
  eng: tr("Engineering"),
  design: tr("Design"),
  qa: "QA",
  ops: tr("Ops"),
  support: tr("Support"),
  marketing: tr("Marketing"),
  sales: tr("Sales"),
  finance: tr("Finance"),
  people: tr("People"),
}));
/** [M120] Who does the most work against their peers, what they've done, and what would keep them. */
function TopPerformers({ s }: { s: GameState }) {
  const [dept, setDept] = useState(""),
    [msg, setMsg] = useState("");
  const all = topPerformers(s),
    xs = all.filter((x) => !dept || roleOf(x.p.role).d === dept);
  const depts = [...new Set(all.map((x) => roleOf(x.p.role).d))];
  const atRisk = all.filter((x) => x.flags.length);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card stack" style={{ gap: 8 }}>
        <div className="cardh">
          <div>
            <h3>{tr("Top performers")}</h3>
            <span className="small mute">
              {tr(
                "The top 20% by work done per day against peers in the same department. Keep them: they're the ones other companies call first.",
              )}
            </span>
          </div>
        </div>
        <div className="kpis">
          <Kpi
            l={tr("Top performers")}
            v={`${all.length}`}
            sub={tr("of {{length}} staff", { length: s.people.filter((p) => !p.founder).length })}
          />
          <Kpi
            l={tr("Paid under market")}
            v={`${all.filter((x) => x.pay < 1).length}`}
            c={all.some((x) => x.pay < 0.9) ? "bad" : undefined}
          />
          <Kpi l={tr("Due a promotion")} v={`${all.filter((x) => x.promo).length}`} />
          <Kpi
            l={tr("At risk of leaving")}
            v={`${all.filter((x) => x.risk >= 0.2).length}`}
            c={all.some((x) => x.risk >= 0.3) ? "bad" : undefined}
          />
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <button className={"btn sm" + (dept ? " ghost" : " primary")} onClick={() => setDept("")}>
            {tr("All ({{length}})", { length: all.length })}
          </button>
          {depts.map((d) => (
            <button key={d} className={"btn sm" + (dept === d ? " primary" : " ghost")} onClick={() => setDept(d)}>
              {DEPT_L[d] ?? d} ({all.filter((x) => roleOf(x.p.role).d === d).length})
            </button>
          ))}
          {atRisk.some((x) => x.fixes.length) && (
            <button
              className="btn sm"
              style={{ marginLeft: "auto" }}
              onClick={() => {
                let n = 0;
                for (const x of atRisk)
                  for (const f of x.fixes) {
                    dispatch(f.act as never);
                    n++;
                  }
                setMsg(tr("{{v0}} raises and promotions done.", { v0: n }));
              }}
            >
              {tr("Fix all ({{v0}})", { v0: atRisk.reduce((a, x) => a + x.fixes.length, 0) })}
            </button>
          )}
        </div>
        {msg && (
          <p className="small good" style={{ margin: 0 }}>
            {msg}
          </p>
        )}
      </div>
      {!xs.length ? (
        <div className="card">
          <p className="small mute" style={{ margin: 0 }}>
            {tr("Nobody yet: people need about a month of work and at least two peers in their department to be compared.")}
          </p>
        </div>
      ) : (
        <div className="card stack" style={{ gap: 0 }}>
          {xs.map((x, i) => (
            <div
              key={x.p.id}
              className="row between small"
              style={{ gap: 10, padding: "8px 0", borderTop: i ? "1px solid var(--line)" : undefined, flexWrap: "nowrap" }}
            >
              <div className="row" style={{ gap: 10, minWidth: 0 }}>
                <b className="num mute" style={{ width: 22, textAlign: "right" }}>
                  {i + 1}
                </b>
                <Av p={x.p} />
                <div style={{ minWidth: 0 }}>
                  <button className="linkbtn" onClick={() => openPerson(x.p.id)}>
                    <b>{tx(x.p.name)}</b>
                  </button>{" "}
                  <span className="mute">
                    · {titleOf(x.p)} · {DEPT_L[roleOf(x.p.role).d] ?? ""}
                  </span>
                  <div className="tiny mute" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                    {say(x.why)}
                  </div>
                  {x.flags.length > 0 && (
                    <div className="tiny" style={{ color: "var(--warn)" }}>
                      {x.flags.map(say).join(" · ")}
                    </div>
                  )}
                </div>
              </div>
              <div className="row" style={{ gap: 8, flex: "0 0 auto", alignItems: "center" }}>
                <div
                  style={{ width: 110 }}
                  title={tr("Better than {{v0}}% of {{peers}} peers in {{v2}}", {
                    v0: Math.round(x.pct * 100),
                    peers: x.peers,
                    v2: DEPT_L[roleOf(x.p.role).d] ?? tr("the department"),
                  })}
                >
                  <div className="tiny mute">{tr("Top {{v0}}%", { v0: Math.max(1, Math.round((1 - x.pct) * 100)) })}</div>
                  <Bar v={x.pct * 100} c="var(--good)" />
                </div>
                <div
                  className="row tiny"
                  style={{ gap: 8, flexWrap: "nowrap" }}
                  title={tr("Skills: Programming, Design, Operations, Sales, Customer service")}
                >
                  {(["Programming", "Design", "Operations", "Sales", "Customer service"] as const).map((l, i) => (
                    <span key={l}>
                      {tr(l)} <b className="num">{Math.round([...x.p.sk, x.p.care ?? 0][i])}</b>
                    </span>
                  ))}
                </div>
                {x.fixes.map((f) =>
                  f.act?.t === "raise" ? (
                    <RaiseButton key={f.kind} s={s} id={x.id} pct={f.act.pct} label={say(f.l)} />
                  ) : (
                    <button
                      key={f.kind}
                      className="btn sm"
                      onClick={() =>
                        setMsg(dispatch(f.act as never) || tr("{{v0}}: done for {{v1}}.", { v0: say(f.l), v1: x.p.name.split(" ")[0] }))
                      }
                    >
                      {say(f.l)}
                    </button>
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      <p className="tiny dim" style={{ margin: 0 }}>
        {tr(
          "Output = work done per working day (features, fixes, tickets, deals…), compared with everyone in the same department as a percentile of a normal curve. New people need about 20 working days to count.",
        )}
      </p>
    </div>
  );
}

/** [#131] after an interview: the specialist skill an applicant would bring to this job (reliability, security, database) */
