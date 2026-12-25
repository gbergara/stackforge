// [#226] The next hire for a product's growth, as your marketing lead (or you) reads it: each option's revenue in six
// months against what it costs, as bars, and a button to post the job.
import { fmt$, type GameState, type Product } from "../engine";
import { roleOf } from "../engine/data/people";
import { confidence } from "../engine/advice";
import { GTM_HORIZON, gtmAdvice, type GtmRole } from "../engine/gtmAdvice";
import { jobMarket } from "../engine/hiring";
import { tr } from "../i18n";
import { Av } from "./kit";
import { dispatch } from "./store";

const label = (r: GtmRole) => (r === "marketer" ? tr("Another marketer") : r === "sales" ? tr("Another salesperson") : tr("Support"));

export function GtmAdviceCard({ s, p }: { s: GameState; p: Product }) {
  const a = gtmAdvice(s, p);
  if (!a) return null;
  const rows = a.opts.filter((o) => o.role !== "support" || a.pick === "support"),
    max = Math.max(1, ...rows.map((o) => Math.max(o.gain, o.cost)));
  const post = (role: GtmRole) =>
    dispatch({
      t: "postJob",
      role,
      lvl: 2,
      sal: jobMarket(s, { lvl: 2, remote: "hybrid", role }),
      remote: "hybrid",
      lang: "",
      chan: "board",
      team: `auto:${p.id}:0`,
    } as never);
  return (
    <div className="card stack">
      <h3>{tr("Next hire for growth")}</h3>
      <div className="row" style={{ gap: 8, alignItems: "center" }}>
        {a.by && <Av p={a.by} />}
        <span className="small mute">
          {a.you || !a.by
            ? tr("Your own reading ({{conf}}). A marketing lead (manager, level 4+) reads it better.", { conf: tr(confidence(a.skill)) })
            : tr("{{name}}, your marketing lead, recommends ({{conf}}):", { name: a.by.name, conf: tr(confidence(a.skill)) })}
        </span>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {a.why}
      </p>
      {rows.map((o) => (
        <div key={o.role} className="stack" style={{ gap: 2 }}>
          <div className="row between small">
            <b>
              {label(o.role)}
              {a.pick === o.role ? " ✓" : ""}
            </b>
            <span className="num mute">
              {o.role === "support"
                ? tr("{{cost}}/month", { cost: fmt$(o.cost) })
                : tr("+{{gain}}/month in {{n}} months · costs {{cost}}/month", { gain: fmt$(o.gain), n: GTM_HORIZON, cost: fmt$(o.cost) })}
            </span>
          </div>
          {o.role !== "support" && (
            <>
              <span className="pbar" title={tr("Revenue it adds")}>
                <i style={{ width: `${(o.gain / max) * 100}%`, background: o.gain > o.cost ? "var(--good)" : "var(--warn)" }} />
              </span>
              <span className="pbar" title={tr("What it costs")}>
                <i style={{ width: `${(o.cost / max) * 100}%`, background: "var(--line)" }} />
              </span>
            </>
          )}
        </div>
      ))}
      <p className="tiny mute" style={{ margin: 0 }}>
        {tr("Top bar: revenue it adds; bottom bar: what it costs (pay and social security). Green when it pays for itself.")}
      </p>
      {a.pick && (
        <button type="button" className="btn sm primary" onClick={() => post(a.pick!)}>
          {tr("Post a job: {{role}}", { role: roleOf(a.pick).l })}
        </button>
      )}
    </div>
  );
}
