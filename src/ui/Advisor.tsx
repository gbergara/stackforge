// [#335] Company advisor: a deterministic strategy review generated from the live GameState.
import { advisorReport, type AdvisorAction, type AdvisorFinding, type AdvisorSeverity } from "../engine/advisor";
import { fmt$, fmtN, shortDate } from "../engine";
import { tr, tx } from "../i18n";
import { Pill, openDeep, type Props } from "./kit";
import { dispatch } from "./store";
import { CATS, MODELS } from "../engine/data/categories";
import { INDUSTRY } from "../engine/data/industries";

const SEV_PILL: Record<AdvisorSeverity, string> = { critical: "bad", warn: "warn", info: "info", good: "good" };
const GO_LABEL: Record<string, string> = {
  products: "Products",
  finance: "Finance",
  team: "Team",
  work: "Client work",
  "team:hiring": "Hiring",
  "team:care": "People care",
  "team:teams": "Teams",
  "work:delivery": "Client work",
  "company:subs": "Subsidiaries",
  "company:lead": "Leadership",
};
const SEV_LABEL: Record<AdvisorSeverity, string> = {
  critical: "Critical",
  warn: "Watch",
  info: "Note",
  good: "Strength",
};
const pct = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n * 100))}%`;

function goPlace(spec?: string, product?: string) {
  if (!spec) return;
  const [screen, tab] = spec.split(":");
  if (product) openDeep(screen, tab ? { [screen]: tab } : {}, product);
  else if (tab) openDeep(screen, { [screen]: tab });
  else openDeep(screen);
}

function ActionCard({ a }: { a: AdvisorAction }) {
  return (
    <article className={"card stack advisor-action advisor-h-" + a.horizon} style={{ gap: 5 }} data-advisor-action={a.id}>
      <div className="row between" style={{ gap: 6, flexWrap: "wrap" }}>
        <Pill k={a.horizon === "now" ? "warn" : a.horizon === "next" ? "info" : ""}>
          {tr(a.horizon === "now" ? "Now" : a.horizon === "next" ? "Next" : "Later")}
        </Pill>
        {a.act && <span className="tiny good">{tr("one-click")}</span>}
      </div>
      <b>{a.title}</b>
      <p className="small" style={{ margin: 0 }}>
        {a.detail}
      </p>
      <span className="tiny mute">
        {tr("Effect")}: <b>{a.effect}</b>
      </span>
      <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
        {a.act && (
          <button
            type="button"
            className="btn sm primary"
            onClick={() => {
              dispatch(a.act!);
            }}
          >
            {tr("Do it")}
          </button>
        )}
        {a.go && (
          <button type="button" className="btn sm" onClick={() => goPlace(a.go, a.product)}>
            {tr("Open")} ›
          </button>
        )}
      </div>
    </article>
  );
}

function FindingCard({ f }: { f: AdvisorFinding }) {
  return (
    <article className={"card stack advisor-finding advisor-" + f.severity} style={{ gap: 6 }} data-advisor-finding={f.id}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <h3 style={{ margin: 0 }}>{f.title}</h3>
        <Pill k={SEV_PILL[f.severity]}>{tr(SEV_LABEL[f.severity])}</Pill>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {f.detail}
      </p>
      {f.evidence.length > 0 && (
        <ul className="advisor-evidence small">
          {f.evidence.map((e, i) => (
            <li key={i}>
              <span className="mute">{e.label}:</span> <b>{e.value}</b>
            </li>
          ))}
        </ul>
      )}
      {f.go && (
        <div className="row">
          <button type="button" className="btn sm" onClick={() => goPlace(f.go)}>
            {tr("Open {{screen}}", { screen: tr(GO_LABEL[f.go] ?? "Company") })} ›
          </button>
        </div>
      )}
    </article>
  );
}

export function Advisor({ s, go }: Props) {
  const report = advisorReport(s),
    m = report.metrics;
  const critical = report.findings.filter((f) => f.severity === "critical").length,
    warn = report.findings.filter((f) => f.severity === "warn").length;
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("Deterministic strategy review · {{date}}", { date: shortDate(s, s.day) })}</div>
          <h1>{tr("Company advisor")}</h1>
        </div>
        <div className="row small" style={{ gap: 8, flexWrap: "wrap" }}>
          <Pill k={critical ? "bad" : warn ? "warn" : "good"}>{tr("{{critical}} critical · {{warn}} watch", { critical, warn })}</Pill>
          <button type="button" className="btn sm primary" onClick={() => dispatch({ t: "advisorAdopt" })}>
            {tr("Add to quarterly goals")}
          </button>
          <button type="button" className="btn sm" onClick={() => go("products")}>
            {tr("Open Products")}
          </button>
        </div>
      </div>
      <div className="callout small" style={{ marginTop: 0 }}>
        <b>
          {report.chair.held
            ? tr("Chaired by CPO {{name}}", { name: report.chair.name === "You" ? tr("You") : report.chair.name })
            : tr("Chaired by you — the CPO seat is empty")}
        </b>
        <span className="mute">
          {" · "}
          {tr(
            "The CPO owns this portfolio review when appointed; add it to quarterly goals and the CPO (or you) carries out its steps. The advisor never changes the game by itself unless you click an action.",
          )}
        </span>
      </div>
      <p className="small mute">
        {tr(
          "This review is calculated from your live save with the same formulas as the simulation: no external AI, no network. It checks product ceilings, one-off revenue, staffing, pricing, clients, hiring, retention and subsidiaries.",
        )}
      </p>
      <section className="stack" style={{ gap: 8, marginBottom: 14 }} aria-label={tr("Action plan")}>
        <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
          <h2 style={{ margin: 0 }}>{tr("Action plan")}</h2>
          <span className="small mute">
            {tr("{{n}} prioritized actions · {{now}} do now", {
              n: report.actions.length,
              now: report.actions.filter((x) => x.horizon === "now").length,
            })}
          </span>
        </div>
        <div className="advisor-actions">
          {report.actions.map((a) => (
            <ActionCard key={a.id} a={a} />
          ))}
        </div>
      </section>
      <div className="ktiles hqkpis" style={{ marginBottom: 12 }}>
        <div className="ktile">
          <span>{tr("Cash")}</span>
          <b>{fmt$(Math.round(m.cash))}</b>
          <small>{tr("{{v0}}/mo profit", { v0: fmt$(Math.round(m.monthlyProfit)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("MRR")}</span>
          <b>{fmt$(Math.round(m.mrr))}</b>
          <small>{tr("base {{v0}} · enterprise {{v1}}", { v0: fmt$(Math.round(m.baseMrr)), v1: fmt$(Math.round(m.bonusMrr)) })}</small>
        </div>
        <div className="ktile">
          <span>{tr("Operating revenue (12m)")}</span>
          <b>{fmt$(Math.round(m.operatingTTM))}</b>
          <small>
            {tr("reported {{v0}} · one-offs {{v1}}", { v0: fmt$(Math.round(m.reportedTTM)), v1: fmt$(Math.round(m.oneOffTTM)) })}
          </small>
        </div>
        <div className="ktile">
          <span>{tr("Stage / rank")}</span>
          <b>{tr(m.stage)}</b>
          <small>
            {tr("#{{rank}} · {{heads}} people", { rank: m.rank, heads: m.heads })}
            {m.nextStage ? ` → ${tr(m.nextStage)}` : ""}
          </small>
        </div>
      </div>
      <div className="stack" style={{ gap: 10, marginBottom: 16 }}>
        {report.findings.map((f) => (
          <FindingCard key={f.id} f={f} />
        ))}
      </div>
      <section className="card stack" style={{ gap: 8, marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>{tr("Product portfolio diagnosis")}</h2>
          <span className="small mute">
            {tr(
              "Ceiling = category market × industry share × hype × our share × platform reach. At or above it, new-user adoption is zero.",
            )}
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
      <section className="card stack" style={{ gap: 6, marginTop: 14 }}>
        <h2>{tr("Advisor method")}</h2>
        <p className="small mute" style={{ margin: 0 }}>
          {tr(
            "The advisor compares your products with their share-based Bass ceiling, separates one-off asset sales from operating revenue, measures support capacity against ticket demand, checks sales/marketing coverage, direct cost of client work, acquisition performance, hiring and retention risk. Every measure uses the existing Engine formulas; it only proposes places to inspect, never changes the game by itself.",
          )}
        </p>
      </section>
    </>
  );
}
