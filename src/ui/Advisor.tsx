// [#335] [#351] Company advisor: what holds the company back today, area by area, with who answers for it and what to do.
import { say } from "../i18n/messages";
import { useState } from "react";
import {
  ADVISOR_AREAS,
  type AdvisorAction,
  type AdvisorArea,
  type AdvisorFinding,
  type AdvisorReport,
  type AdvisorSeverity,
} from "../engine/advisor";
import { ceoSkill, hasExecTeam, judgement } from "../engine/exec";
import {
  canLeadStrategy,
  csoPay,
  homeArea,
  knows,
  oldJob,
  review,
  REVIEW_DAYS,
  REVIEWS,
  reviewDays,
  reviewFee,
  seenReport,
  strategist,
  strategySkill,
  weakAreas,
} from "../engine/strategist";
import { titleOf } from "../engine/people";
import { perLang } from "../i18n/core";
import type { GameState, Person } from "../engine/types";
import { hire } from "./screens/Leadership";
import { dateStr, fmt$, fmtN } from "../engine";
import { tr, tx } from "../i18n";
import { Av, Pill, openDeep, useDeepTab, type Props } from "./kit";
import { openPerson } from "./face";
import { dispatch } from "./store";
import { CATS, MODELS } from "../engine/data/categories";
import { INDUSTRY } from "../engine/data/industries";

const SEV_PILL: Record<AdvisorSeverity, string> = { critical: "bad", warn: "warn", info: "info", good: "good" };
const SEV_LABEL: Record<AdvisorSeverity, string> = { critical: "Critical", warn: "Watch", info: "Note", good: "Strength" };
const AREA: Record<AdvisorArea, { l: string; seat: string }> = {
  money: { l: "Money", seat: "CFO" },
  products: { l: "Products", seat: "CPO" },
  tech: { l: "Technology", seat: "CTO" },
  people: { l: "People", seat: "Head of People" },
  services: { l: "Client services", seat: "COO" },
};
export const advisorLabels = () => [tr("Money"), tr("Products"), tr("Technology"), tr("People"), tr("Client services")];
const pct = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n * 100))}%`;

function goPlace(spec?: string, product?: string) {
  if (!spec) return;
  const [screen, tab] = spec.split(":"),
    key = screen.startsWith("sub?") ? "arm" : screen;
  openDeep(screen, tab ? { [key]: tab } : {}, product);
}

/** One area: how it's doing and who answers for it. Pressing it shows only that area. */
function AreaTile({ s, r, a, on, set }: { s: GameState; r: AdvisorReport; a: AdvisorArea; on: boolean; set: () => void }) {
  const f = r.findings.filter((x) => x.area === a),
    crit = f.filter((x) => x.severity === "critical").length,
    warn = f.filter((x) => x.severity === "warn").length,
    who = r.owners[a],
    cso = strategist(s),
    looked = cso ? !weakAreas(s, cso).includes(a) : !!review(s),
    k = crit ? "bad" : warn ? "warn" : looked ? "good" : "info";
  return (
    <button type="button" className={"advarea " + k} aria-pressed={on} onClick={set} data-advisor-area={a}>
      <span className="row between">
        <b>{tr(AREA[a].l)}</b>
        <Pill k={k}>
          {crit
            ? tr("Critical: {{n}}", { n: crit })
            : warn
              ? tr("Watch: {{n}}", { n: warn })
              : looked
                ? tr("Fine")
                : cso
                  ? tr("Not looked at closely")
                  : tr("Nobody is looking")}
        </Pill>
      </span>
      <span className="row tiny mute" style={{ gap: 5 }}>
        {who ? (
          <>
            <Av p={who} plain /> {tr("{{name}}, {{seat}}", { name: who.name, seat: AREA[a].seat })}
          </>
        ) : (
          tr("You (no {{seat}})", { seat: AREA[a].seat })
        )}
      </span>
    </button>
  );
}

function FindingCard({ f, acts }: { f: AdvisorFinding; acts: AdvisorAction[] }) {
  return (
    <article className={"card advisor-finding advisor-" + f.severity} data-advisor-finding={f.id}>
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Pill k={SEV_PILL[f.severity]}>{tr(SEV_LABEL[f.severity])}</Pill>
          <span className="tiny mute">{tr(AREA[f.area].l)}</span>
        </div>
        <h3 style={{ margin: 0 }}>{f.title}</h3>
        <p className="small" style={{ margin: 0 }}>
          {f.detail}
        </p>
        {f.evidence.length > 0 && (
          <dl className="advisor-evidence small">
            {f.evidence.map((e, i) => (
              <div key={i}>
                <dt>{e.label}</dt>
                <dd className="num">{e.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="stack advisor-do" style={{ gap: 8 }}>
        {acts.map((a) => (
          <div key={a.id} className="stack advisor-action" style={{ gap: 4 }} data-advisor-action={a.id}>
            <b className="small">{say(a.title)}</b>
            <span className="small mute">{say(a.detail)}</span>
            <span className="tiny good">{say(a.effect)}</span>
            <div className="row" style={{ gap: 5 }}>
              {a.act && (
                <button type="button" className="btn sm primary" onClick={() => dispatch(a.act!)}>
                  {tr("Do it")}
                </button>
              )}
              {a.go && (
                <button
                  type="button"
                  className={"btn sm" + (a.act ? " ghost" : "")}
                  aria-label={tr("Go there: {{title}}", { title: say(a.title) })}
                  onClick={() => goPlace(a.go, a.product)}
                >
                  {tr("Go there")} ›
                </button>
              )}
            </div>
          </div>
        ))}
        {!acts.length && f.go && (
          <button type="button" className="btn sm" aria-label={tr("Go there: {{title}}", { title: f.title })} onClick={() => goPlace(f.go)}>
            {tr("Go there")} ›
          </button>
        )}
      </div>
    </article>
  );
}

/** Who sells a review, in words. */
const SELLER = perLang(
  (): Record<string, { l: string; tip: string }> => ({
    solo: { l: tr("A young consultant"), tip: tr("Sees the easy problems and few of the rest.") },
    firm: { l: tr("An established firm"), tip: tr("Sees most problems, but few of the hard ones.") },
    top: { l: tr("A top firm"), tip: tr("Misses little: also most of the hard ones, such as a market that is full.") },
  }),
);

/** Who advises you, and the three ways to get someone. */
function Who({ s, r }: { s: GameState; r: AdvisorReport }) {
  const cso = strategist(s),
    v = review(s),
    [more, setMore] = useState(false),
    open = more || (!cso && !v);
  return (
    <section className="card stack" style={{ gap: 10, marginBottom: 12 }} aria-label={tr("Who advises you")}>
      <div className="row between wrap" style={{ gap: 10 }}>
        {cso ? (
          <Holder s={s} p={cso} />
        ) : (
          <div>
            <h2 style={{ margin: 0 }}>{v ? tr("A consultant's report") : tr("Nobody advises you")}</h2>
            {!v && (
              <span className="small mute">
                {tr("You only see what anyone would notice. The better your advisor, the more problems they find.")}
              </span>
            )}
          </div>
        )}
        {(cso || v) && (
          <button type="button" className="btn sm ghost" aria-expanded={open} onClick={() => setMore(!more)}>
            {tr("Get advice")}
          </button>
        )}
      </div>
      {v && (
        <p className="small" style={{ margin: 0 }}>
          {tr("{{who}}, {{date}}. Problems found: {{n}}, still open: {{open}}. Good for {{days}} more days.", {
            who: SELLER[v.kind]?.l ?? "",
            date: dateStr(s, v.day),
            n: v.ids.length,
            open: v.ids.filter((id) => r.findings.some((f) => f.id === id)).length,
            days: REVIEW_DAYS - (s.day - v.day),
          })}
        </p>
      )}
      {open && <Ways s={s} cso={!!cso} />}
    </section>
  );
}

function Holder({ s, p }: { s: GameState; p: Person }) {
  const know = knows(s, p),
    weak = weakAreas(s, p),
    home = homeArea(s, p),
    others = ADVISOR_AREAS.filter((a) => a !== home),
    skill = strategySkill(s, p, others[0]);
  return (
    <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
      <Av p={p} />
      <div className="stack" style={{ gap: 3 }}>
        <span>
          <button type="button" className="alink" onClick={() => openPerson(p.id)}>
            <b>{p.name}</b>
          </button>{" "}
          <span className="small mute">CSO</span>
        </span>
        <span className="small">
          {tr("Judgement: {{word}} ({{n}}/100). Best at: {{area}}.", {
            word: tr(judgement(skill)),
            n: Math.max(0, Math.round(skill)),
            area: tr(AREA[home].l),
          })}
        </span>
        {know < 1 && (
          <span className="small warn">
            {tr("Still getting to know the company: {{n}}%. They miss more until then.", { n: Math.round(know * 100) })}
          </span>
        )}
        {weak.length > 0 && (
          <span className="small warn">
            {tr("Likely to miss problems in: {{areas}}.", { areas: weak.map((a) => tr(AREA[a].l)).join(", ") })}
          </span>
        )}
        {oldJob(s, p) && (
          <button type="button" className="btn sm ghost" style={{ justifySelf: "start" }} onClick={() => dispatch({ t: "returnCso" })}>
            {tr("Give them their old job back")}
          </button>
        )}
      </div>
    </div>
  );
}

function Ways({ s, cso }: { s: GameState; cso: boolean }) {
  const leaders = s.people
    .filter(canLeadStrategy)
    .sort((a, b) => ceoSkill(b) - ceoSkill(a))
    .slice(0, 4);
  return (
    <div className="adviceways">
      <div className="stack" style={{ gap: 8 }} data-advice-way="review">
        <b>{tr("Buy a review")}</b>
        <span className="small mute">
          {tr("One look at the company, {{n}} working days of a consultant's time. The report is good for three months.", {
            n: reviewDays(s),
          })}
        </span>
        {REVIEWS.map((k) => {
          const fee = reviewFee(s, k),
            short = !s.company || s.cash < fee;
          return (
            <div key={k.id} className="adviceoffer">
              <span className="small">
                <b>{SELLER[k.id].l}</b>
                <br />
                <span className="mute">{SELLER[k.id].tip}</span>
              </span>
              <button
                type="button"
                className="btn sm"
                aria-label={tr("Buy a review: {{who}}, {{fee}}", { who: SELLER[k.id].l, fee: fmt$(fee) })}
                aria-disabled={short ? "true" : undefined}
                title={short ? (s.company ? tr("Not enough cash") : tr("Register a company first (Company screen).")) : undefined}
                onClick={() => !short && dispatch({ t: "buyReview", kind: k.id })}
              >
                {fmt$(fee)}
              </button>
            </div>
          );
        })}
      </div>
      {!cso && (
        <div className="stack" style={{ gap: 8 }} data-advice-way="promote">
          <b>{tr("Promote a leader")}</b>
          <span className="small mute">{tr("They know the company from day one. Their old job is left empty.")}</span>
          {leaders.map((p) => (
            <div key={p.id} className="adviceoffer">
              <span className="small">
                <b>{p.name}</b> <span className="mute">{titleOf(p)}</span>
                <br />
                <span className="mute">
                  {tr("Judgement: {{word}} ({{n}}/100)", { word: tr(judgement(ceoSkill(p))), n: Math.round(ceoSkill(p)) })}
                </span>
              </span>
              <button
                type="button"
                className="btn sm"
                aria-label={tr("Make {{name}} your CSO at {{v0}} a month", { name: p.name, v0: fmt$(csoPay(s, p)) })}
                onClick={() => dispatch({ t: "appointCso", id: p.id })}
              >
                {tr("{{v0}}/mo", { v0: fmt$(csoPay(s, p)) })}
              </button>
            </div>
          ))}
          {!leaders.length && <span className="small">{tr("Nobody yet: it takes a manager or above.")}</span>}
        </div>
      )}
      {!cso && (
        <div className="stack" style={{ gap: 8 }} data-advice-way="hire">
          <b>{tr("Hire a CSO")}</b>
          <span className="small mute">
            {tr("The whole job market to choose from. They need about three months to know the company, and see less until then.")}
          </span>
          <button type="button" className="btn sm" style={{ justifySelf: "start" }} onClick={() => hire("cso")}>
            {tr("Post the job")}
          </button>
        </div>
      )}
    </div>
  );
}

export function Advisor({ s }: Props) {
  const report = seenReport(s),
    m = report.metrics;
  const [area, setArea] = useDeepTab<AdvisorArea | "all">("advisor", "all");
  const [all, setAll] = useState(false);
  const shown = report.findings.filter((f) => area === "all" || f.area === area),
    urgent = shown.filter((f) => f.severity === "critical" || f.severity === "warn"),
    rest = shown.filter((f) => f.severity === "info" || f.severity === "good"),
    team = hasExecTeam(s),
    why = !team
      ? tr("Quarterly goals need an executive team: hire a C-level or take a seat first.")
      : !report.actions.length
        ? tr("There is nothing to add: the advisor has no actions today.")
        : "";
  const row = (f: AdvisorFinding) => <FindingCard key={f.id} f={f} acts={report.actions.filter((a) => a.solves === f.id)} />;
  return (
    <>
      <div className="head slim">
        <div>
          <h1>{tr("Company advisor")}</h1>
          <span className="small mute">{tr("What holds the company back today, worst first, as far as your advisor can see.")}</span>
        </div>
        <button
          type="button"
          className="btn primary"
          aria-disabled={why ? "true" : undefined}
          title={why || tr("The most urgent actions become steps of one goal; each area's chief works on theirs.")}
          onClick={() => !why && dispatch({ t: "advisorAdopt" })}
        >
          {tr("Add to quarterly goals")}
        </button>
      </div>
      {why && report.actions.length > 0 && <p className="tiny mute">{why}</p>}
      <Who s={s} r={report} />
      <div className="advareas" role="group" aria-label={tr("Areas")}>
        {ADVISOR_AREAS.map((a) => (
          <AreaTile key={a} s={s} r={report} a={a} on={area === a} set={() => setArea(area === a ? "all" : a)} />
        ))}
      </div>
      <div className="ktiles hqkpis" style={{ marginBottom: 12 }}>
        <div className="ktile">
          <span>{tr("Cash")}</span>
          <b>{fmt$(Math.round(m.cash))}</b>
          <small>
            {m.runway === Infinity
              ? tr("not shrinking")
              : tr("lasts {{n}} months at this pace", { n: m.runway.toFixed(m.runway < 10 ? 1 : 0) })}
          </small>
        </div>
        <div className="ktile">
          <span>{tr("MRR")}</span>
          <b>{fmt$(Math.round(m.mrr))}</b>
          <small>{tr("{{v0}} from enterprise deals", { v0: fmt$(Math.round(m.bonusMrr)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Operating revenue (12m)")}</span>
          <b>{fmt$(Math.round(m.operatingTTM))}</b>
          <small>{tr("plus {{v0}} of one-off sales", { v0: fmt$(Math.round(m.oneOffTTM)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Stage / rank")}</span>
          <b>{tr(m.stage)}</b>
          <small>{tr("#{{rank}} · {{heads}} people", { rank: m.rank, heads: m.heads })}</small>
        </div>
      </div>
      <section className="stack" style={{ gap: 10, marginBottom: 16 }} aria-label={tr("Findings")}>
        {urgent.map(row)}
        {!urgent.length && (
          <div className="card stack" style={{ gap: 4 }} data-advisor-clear>
            <h2 className="good">{tr("Nothing urgent")}</h2>
            <p className="small mute" style={{ margin: 0 }}>
              {s.company
                ? strategist(s) || review(s)
                  ? tr("No problem needs you now. Come back after a change of plans, or when a month closes.")
                  : tr("None of the problems anyone would notice. There may be others that only a strategic advisor would see.")
                : tr("There is no company to review yet. Once it has people, clients or a product, this page says what to fix first.")}
            </p>
          </div>
        )}
        {rest.length > 0 && (
          <button type="button" className="btn sm ghost" aria-expanded={all || !urgent.length} onClick={() => setAll(!all)}>
            {tr("Notes and strengths ({{n}})", { n: rest.length })}
          </button>
        )}
        {(all || !urgent.length) && rest.map(row)}
      </section>
      {report.products.length > 0 && (strategist(s) || review(s)) && (area === "all" || area === "products") && (
        <Portfolio report={report} />
      )}
      <p className="tiny mute">
        {tr("Calculated from your own game with the same formulas as the simulation, all listed on the Engine screen.")}
      </p>
    </>
  );
}

function Portfolio({ report }: { report: AdvisorReport }) {
  return (
    <>
      <section className="card stack" style={{ gap: 8, marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>{tr("Product portfolio diagnosis")}</h2>
          <span className="small mute">
            {tr("The ceiling is everyone who would use it at your share of the market. At the ceiling, nobody new signs up.")}
          </span>
        </div>
        <div className="scroll" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>{tr("Product")}</th>
                <th className="r">{tr("Users")}</th>
                <th className="r">{tr("Ceiling")}</th>
                <th className="r">{tr("MRR")}</th>
                <th className="r">{tr("13w users")}</th>
                <th className="r">{tr("Marketing")}</th>
                <th className="r">{tr("Sales")}</th>
                <th className="r">{tr("Rating")}</th>
                <th>{tr("Status")}</th>
              </tr>
            </thead>
            <tbody>
              {report.products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{tx(p.name)}</b>
                    <div className="tiny mute">
                      {tr(CATS[p.cat as keyof typeof CATS].l)} · {tr(MODELS[p.model as keyof typeof MODELS].l)}
                      {p.industry ? ` · ${tr(INDUSTRY[p.industry].l)}` : ""}
                    </div>
                  </td>
                  <td className="r num">{fmtN(p.users)}</td>
                  <td className="r num">{fmtN(p.ceiling)}</td>
                  <td className="r num">{fmt$(p.mrr)}</td>
                  <td className={"r num " + ((p.growth13 ?? 0) < 0 ? "bad" : "good")}>{p.growth13 == null ? "—" : pct(p.growth13)}</td>
                  <td className="r num">{p.marketing.toFixed(2)}</td>
                  <td className="r num">{p.sales.toFixed(2)}</td>
                  <td className="r num">{p.rating.toFixed(2)}</td>
                  <td className="small">
                    {p.industry ? <Pill k="warn">{tr("Industry lock")}</Pill> : null}{" "}
                    {p.atCeiling ? <Pill k="bad">{tr("At ceiling")}</Pill> : null}{" "}
                    {!p.atCeiling && p.marketing <= 0.001 && p.mrr >= 1000 ? <Pill k="warn">{tr("No marketing")}</Pill> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="card stack" style={{ gap: 8 }}>
        <div>
          <h2 style={{ margin: 0 }}>{tr("Category headroom")}</h2>
          <span className="small mute">{tr("Saturation above 100% means users already exceed the share-based ceiling.")}</span>
        </div>
        <div className="scroll" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>{tr("Category")}</th>
                <th className="r">{tr("Market users")}</th>
                <th className="r">{tr("Our share")}</th>
                <th className="r">{tr("Users")}</th>
                <th className="r">{tr("Ceiling")}</th>
                <th className="r">{tr("Headroom")}</th>
                <th className="r">{tr("MRR")}</th>
                <th className="r">{tr("Saturation")}</th>
              </tr>
            </thead>
            <tbody>
              {report.categories.map((c) => (
                <tr key={c.cat}>
                  <td>
                    <b>{tr(c.label)}</b>
                  </td>
                  <td className="r num">{fmtN(Math.round(c.market))}</td>
                  <td className="r num">{pct(c.share)}</td>
                  <td className="r num">{fmtN(c.users)}</td>
                  <td className="r num">{fmtN(c.ceiling)}</td>
                  <td className={"r num " + (c.headroom < 0 ? "bad" : "good")}>
                    {c.headroom < 0 ? "−" : "+"}
                    {fmtN(Math.abs(c.headroom))}
                  </td>
                  <td className="r num">{fmt$(c.mrr)}</td>
                  <td className={"r num " + (c.saturation > 1 ? "bad" : "good")}>{Math.round(c.saturation * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}
