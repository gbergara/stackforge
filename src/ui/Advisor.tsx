// [#335] [#351] Company advisor: what holds the company back today, area by area, with who answers for it and what to do.
import { say } from "../i18n/messages";
import { useState } from "react";
import {
  advisor,
  type AdvisorAction,
  type AdvisorArea,
  type AdvisorFinding,
  type AdvisorOutlook,
  type AdvisorPage,
  type AdvisorSeverity,
  type StratCall,
} from "../engine/advisor";
import { judgement } from "../engine/exec";
import { stageOf } from "../engine/ranking";
import { titleOf } from "../engine/people";
import { perLang } from "../i18n/core";
import type { GameState } from "../engine/types";
import { hire } from "./screens/Leadership";
import { dateStr, fmt$, fmtN } from "../engine";
import { person } from "../engine/core";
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
function AreaTile({ s, a, on, set }: { s: GameState; a: AdvisorArea; on: boolean; set: () => void }) {
  const { report, owners, strategist, review } = advisor(s),
    f = report.findings.filter((x) => x.area === a),
    crit = f.filter((x) => x.severity === "critical").length,
    warn = f.filter((x) => x.severity === "warn").length,
    owner = owners.find(([x]) => x === a)?.[1],
    who = owner && person(s, owner),
    looked = strategist ? !strategist.weak.includes(a) : !!review,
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
                : strategist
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

/** What a forecast is about, in words. */
const numberName = (s: GameState, what: string, pid?: string | null) => {
  const name = pid && s.products.find((p) => p.id === pid)?.name;
  if (what === "cash") return tr("Cash");
  if (what === "users") return tr("Users of {{name}}", { name: name || "—" });
  return name ? tr("Subscriptions of {{name}}, a month", { name }) : tr("Subscriptions, a month");
};
const numberShown = (what: string, n: number) => (what === "users" ? fmtN(Math.round(n)) : fmt$(Math.round(n)));

/** A number today and the range the strategist expects, on one line from the lowest to the highest. */
function Range({ s, o }: { s: GameState; o: AdvisorOutlook }) {
  const all = [o.now, o.lo, o.hi],
    from = Math.min(...all),
    span = Math.max(...all) - from || 1,
    at = (n: number) => `${((n - from) / span) * 100}%`,
    show = (n: number) => numberShown(o.what, n);
  return (
    <div className="stack" style={{ gap: 3 }} data-outlook={o.what}>
      <span className="small">
        {tr("{{what}}: {{now}} now. In three months they expect {{lo}} to {{hi}}.", {
          what: numberName(s, o.what, o.pid),
          now: show(o.now),
          lo: show(o.lo),
          hi: show(o.hi),
        })}
      </span>
      <div className="outlook" aria-hidden="true">
        <i style={{ left: at(o.lo), width: `${((o.hi - o.lo) / span) * 100}%` }} />
        <b style={{ left: at(o.now) }} />
      </div>
    </div>
  );
}

function FindingCard({ s, f, acts, o }: { s: GameState; f: AdvisorFinding; acts: AdvisorAction[]; o?: AdvisorOutlook }) {
  return (
    <article className={"card advisor-finding advisor-" + f.severity} data-advisor-finding={f.id}>
      <div className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          <Pill k={SEV_PILL[f.severity]}>{tr(SEV_LABEL[f.severity])}</Pill>
          <span className="tiny mute">{tr(AREA[f.area].l)}</span>
        </div>
        <h3 style={{ margin: 0 }}>{say(f.title)}</h3>
        <p className="small" style={{ margin: 0 }}>
          {say(f.detail)}
        </p>
        {f.evidence.length > 0 && (
          <dl className="advisor-evidence small">
            {f.evidence.map((e, i) => (
              <div key={i}>
                <dt>{say(e.label)}</dt>
                <dd className="num">{say(e.value)}</dd>
              </div>
            ))}
          </dl>
        )}
        {o && <Range s={s} o={o} />}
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
          <button
            type="button"
            className="btn sm"
            aria-label={tr("Go there: {{title}}", { title: say(f.title) })}
            onClick={() => goPlace(f.go)}
          >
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
function Who({ s }: { s: GameState }) {
  const { strategist: cso, review: v } = advisor(s),
    [more, setMore] = useState(false),
    open = more || (!cso && !v);
  return (
    <section className="card stack" style={{ gap: 10, marginBottom: 12 }} aria-label={tr("Who advises you")}>
      <div className="row between wrap" style={{ gap: 10 }}>
        {cso ? (
          <Holder s={s} h={cso} />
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
            n: v.found,
            open: v.open,
            days: v.left,
          })}
        </p>
      )}
      {open && <Ways s={s} cso={!!cso} />}
    </section>
  );
}

function Holder({ s, h }: { s: GameState; h: NonNullable<AdvisorPage["strategist"]> }) {
  const p = person(s, h.id)!,
    { knows: know, weak, home, skill } = h;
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
        {h.promoted && (
          <button type="button" className="btn sm ghost" style={{ justifySelf: "start" }} onClick={() => dispatch({ t: "returnCso" })}>
            {tr("Give them their old job back")}
          </button>
        )}
      </div>
    </div>
  );
}

function Ways({ s, cso }: { s: GameState; cso: boolean }) {
  const { leaders, reviews, reviewDays } = advisor(s);
  return (
    <div className="adviceways">
      <div className="stack" style={{ gap: 8 }} data-advice-way="review">
        <b>{tr("Buy a review")}</b>
        <span className="small mute">
          {tr("One look at the company, {{n}} working days of a consultant's time. The report is good for three months.", {
            n: reviewDays,
          })}
        </span>
        {reviews.map(([id, fee]) => {
          const short = !s.company || s.cash < fee;
          return (
            <div key={id} className="adviceoffer">
              <span className="small">
                <b>{SELLER[id].l}</b>
                <br />
                <span className="mute">{SELLER[id].tip}</span>
              </span>
              <button
                type="button"
                className="btn sm"
                aria-label={tr("Buy a review: {{who}}, {{fee}}", { who: SELLER[id].l, fee: fmt$(fee) })}
                aria-disabled={short ? "true" : undefined}
                title={short ? (s.company ? tr("Not enough cash") : tr("Register a company first (Company screen).")) : undefined}
                onClick={() => !short && dispatch({ t: "buyReview", kind: id })}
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
          {leaders
            .map((l) => ({ ...l, p: person(s, l.id)! }))
            .map(({ p, skill, pay }) => (
              <div key={p.id} className="adviceoffer">
                <span className="small">
                  <b>{p.name}</b> <span className="mute">{titleOf(p)}</span>
                  <br />
                  <span className="mute">
                    {tr("Judgement: {{word}} ({{n}}/100)", { word: tr(judgement(skill)), n: Math.round(skill) })}
                  </span>
                </span>
                <button
                  type="button"
                  className="btn sm"
                  aria-label={tr("Make {{name}} your CSO at {{v0}} a month", { name: p.name, v0: fmt$(pay) })}
                  onClick={() => dispatch({ t: "appointCso", id: p.id })}
                >
                  {tr("{{v0}}/mo", { v0: fmt$(pay) })}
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

/** What the strategist sees coming, before it is a problem. */
function Soon({ s }: { s: GameState }) {
  const { soon } = advisor(s);
  if (!soon.length) return null;
  return (
    <section className="card stack" style={{ gap: 10, marginBottom: 12 }} aria-label={tr("On its way")} data-advisor-soon>
      <h2 style={{ margin: 0 }}>{tr("On its way")}</h2>
      {soon.map((x) => (
        <div key={x.id} className="row between wrap" style={{ gap: 10 }}>
          <div className="stack" style={{ gap: 2, flex: "1 1 300px" }}>
            <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              <b>{say(x.title)}</b> <Pill k="warn">{tr("in about {{n}} mo", { n: x.months })}</Pill>
            </span>
            <span className="small mute">{say(x.detail)}</span>
          </div>
          <button
            type="button"
            className="btn sm"
            aria-label={tr("Go there: {{title}}", { title: say(x.title) })}
            onClick={() => goPlace(x.go)}
          >
            {tr("Go there")} ›
          </button>
        </div>
      ))}
    </section>
  );
}

function CallRow({ s, c }: { s: GameState; c: StratCall }) {
  const known = c.what != null && c.lo != null && c.hi != null,
    show = (n: number) => numberShown(c.what!, n),
    ok = known && c.end != null && c.end >= c.lo! && c.end <= c.hi!;
  return (
    <tr>
      <td>
        <b>{say(c.l)}</b>
        <div className="tiny mute">
          {tr("{{name}}, {{date}}", { name: person(s, c.by)?.name ?? tr("someone who left"), date: dateStr(s, c.day) })}
        </div>
      </td>
      <td className="small">
        {known
          ? tr("{{what}}: {{lo}} to {{hi}}", { what: numberName(s, c.what!, c.pid), lo: show(c.lo!), hi: show(c.hi!) })
          : tr("No number to judge it by")}
      </td>
      <td className="small num">
        {!known ? "—" : c.end == null ? tr("To be checked on {{date}}", { date: dateStr(s, c.day + 90) }) : show(c.end)}
      </td>
      <td>
        {known && c.end != null && (
          <Pill k={ok ? "good" : c.end > c.hi! ? "info" : "warn"}>{ok ? tr("Right") : c.end > c.hi! ? tr("Higher") : tr("Lower")}</Pill>
        )}
      </td>
    </tr>
  );
}

/** The advice you followed, what they expected and what happened. */
function TrackRecord({ s }: { s: GameState }) {
  const { calls, right, judged, waiting } = advisor(s).record,
    [all, setAll] = useState(false);
  if (!calls.length && !waiting.length) return null;
  const old = waiting.filter((x) => s.day - x.day >= 60).length;
  return (
    <section className="card stack" style={{ gap: 8, marginBottom: 14 }} data-advisor-record>
      <div>
        <h2 style={{ margin: 0 }}>{tr("Track record")}</h2>
        <span className="small mute">
          {judged
            ? tr("Forecasts that held: {{right}} of {{judged}}. Each is checked three months after you follow the advice.", {
                right,
                judged,
              })
            : tr("Nothing to judge yet: each forecast is checked three months after you follow the advice.")}
        </span>
      </div>
      {old > 0 && (
        <span className="small warn">
          {tr("Advice waiting for over two months: {{n}}. A strategist nobody listens to loses morale.", { n: old })}
        </span>
      )}
      {calls.length > 0 && (
        <div className="scroll" style={{ overflowX: "auto" }}>
          <table className="table">
            <thead>
              <tr>
                <th>{tr("Advice you followed")}</th>
                <th>{tr("They expected")}</th>
                <th>{tr("It was")}</th>
                <th>{tr("Result")}</th>
              </tr>
            </thead>
            <tbody>
              {(all ? calls : calls.slice(0, 5)).map((c) => (
                <CallRow key={`${c.id}-${c.day}`} s={s} c={c} />
              ))}
            </tbody>
          </table>
        </div>
      )}
      {calls.length > 5 && (
        <button type="button" className="btn sm ghost" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? tr("Show less") : tr("Show all ({{n}})", { n: calls.length })}
        </button>
      )}
    </section>
  );
}

export function Advisor({ s }: Props) {
  const page = advisor(s),
    { report, metrics: m, strategist, review } = page;
  const [area, setArea] = useDeepTab<AdvisorArea | "all">("advisor", "all");
  const [all, setAll] = useState(false);
  const shown = report.findings.filter((f) => area === "all" || f.area === area),
    urgent = shown.filter((f) => f.severity === "critical" || f.severity === "warn"),
    rest = shown.filter((f) => f.severity === "info" || f.severity === "good"),
    why = !page.team
      ? tr("Quarterly goals need an executive team: hire a C-level or take a seat first.")
      : !report.actions.length
        ? tr("There is nothing to add: the advisor has no actions today.")
        : "";
  const ahead = new Map(page.outlooks);
  const row = (f: AdvisorFinding) => (
    <FindingCard key={f.id} s={s} f={f} o={ahead.get(f.id)} acts={report.actions.filter((a) => a.solves === f.id)} />
  );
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
      <Who s={s} />
      <div className="advareas" role="group" aria-label={tr("Areas")}>
        {page.owners.map(([a]) => (
          <AreaTile key={a} s={s} a={a} on={area === a} set={() => setArea(area === a ? "all" : a)} />
        ))}
      </div>
      <div className="ktiles hqkpis" style={{ marginBottom: 12 }}>
        <div className="ktile">
          <span>{tr("Cash")}</span>
          <b>{fmt$(Math.round(m.cash))}</b>
          <small>
            {m.runway == null ? tr("not shrinking") : tr("lasts {{n}} months at this pace", { n: m.runway.toFixed(m.runway < 10 ? 1 : 0) })}
          </small>
        </div>
        <div className="ktile">
          <span>{tr("MRR")}</span>
          <b>{fmt$(Math.round(m.mrr))}</b>
          <small>{tr("{{v0}} from enterprise deals", { v0: fmt$(Math.round(m.deals)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Operating revenue (12m)")}</span>
          <b>{fmt$(Math.round(m.operating))}</b>
          <small>{tr("plus {{v0}} of one-off sales", { v0: fmt$(Math.round(m.oneOff)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Stage / rank")}</span>
          <b>{tr(stageOf(s).l)}</b>
          <small>{tr("#{{rank}} · {{heads}} people", { rank: m.rank, heads: m.heads })}</small>
        </div>
      </div>
      <Soon s={s} />
      <section className="stack" style={{ gap: 10, marginBottom: 16 }} aria-label={tr("Findings")}>
        {urgent.map(row)}
        {!urgent.length && (
          <div className="card stack" style={{ gap: 4 }} data-advisor-clear>
            <h2 className="good">{tr("Nothing urgent")}</h2>
            <p className="small mute" style={{ margin: 0 }}>
              {s.company
                ? strategist || review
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
      <TrackRecord s={s} />
      {page.products.length > 0 && (strategist || review) && (area === "all" || area === "products") && <Portfolio s={s} page={page} />}
      <p className="tiny mute">
        {tr("Calculated from your own game with the same formulas as the simulation, all listed on the Engine screen.")}
      </p>
    </>
  );
}

function Portfolio({ s, page }: { s: GameState; page: AdvisorPage }) {
  const products = page.products.map((p) => ({ ...s.products.find((x) => x.id === p.id)!, ...p }));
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
              {products.map((p) => (
                <tr key={p.id}>
                  <td>
                    <b>{tx(p.name)}</b>
                    <div className="tiny mute">
                      {tr(CATS[p.cat].l)} · {tr(MODELS[p.model].l)}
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
              {page.categories.map((c) => (
                <tr key={c.cat}>
                  <td>
                    <b>{tr(CATS[c.cat].l)}</b>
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
