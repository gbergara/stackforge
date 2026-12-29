// [#33, #135] Industries: who buys business software, how many of them there are, what they can pay, and the rules to
// sell there. Generated from the engine tables (industryRows): sort by any column, filter by group or by the year's
// rules, compare with bars, and open one to see what selling to it means.
import type { GameState } from "../../engine";
import { year } from "../../engine/core";
import { type IndRow, industryRows, type RuleState } from "../../engine/industryMap";
import { tr, tx } from "../../i18n/core";
import { Bar, openDeep, Pill, useDeepTab } from "../kit";

type SortKey = "l" | "share" | "value" | "market" | "now";
type Grp = "all" | "Industry and construction" | "Services";
type RuleF = "any" | "now" | "soon" | "none";

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const ruleLabel = (st: RuleState, from: number) =>
  st === "now" ? tr("In force") : st === "soon" ? tr("Next year: on the backlog") : tr("From {{y}}", { y: from });
const ruleKind = (st: RuleState) => (st === "now" ? "warn" : st === "soon" ? "info" : "");

export function Industries({ s }: { s: GameState }) {
  const y = year(s),
    rows = industryRows(s);
  const [sort, setSort] = useDeepTab<SortKey>("isort", "market");
  const [grp, setGrp] = useDeepTab<Grp>("igrp", "all");
  const [rf, setRf] = useDeepTab<RuleF>("irule", "any");
  const [selId, setSel] = useDeepTab<string>("ind", "");
  const max = { share: 0, value: 0, market: 0 };
  for (const r of rows) for (const k of ["share", "value", "market"] as const) max[k] = Math.max(max[k], r[k]);
  const shown = rows
    .filter((r) => grp === "all" || r.group === grp)
    .filter((r) =>
      rf === "any"
        ? true
        : rf === "now"
          ? r.now > 0
          : rf === "soon"
            ? r.rules.some((x) => x.state !== "now")
            : r.rules.length === 0 || r.now === 0,
    )
    .sort((a, b) => (sort === "l" ? tr(a.l).localeCompare(tr(b.l)) : b[sort] - a[sort]));
  const sel = rows.find((r) => r.id === selId) ?? shown[0] ?? rows[0];
  const cols: [SortKey, string][] = [
    ["l", tr("Industry")],
    ["share", tr("Share of companies")],
    ["value", tr("Spending power")],
    ["market", tr("Market size")],
    ["now", tr("Rules in {{y}}", { y })],
  ];
  const mine = rows.filter((r) => r.mine.length);
  const chips = <T extends string>(label: string, cur: T, set: (v: T) => void, opts: [T, string][]) => (
    <div className="row" style={{ gap: 6, flexWrap: "wrap" }} role="group" aria-label={label}>
      {opts.map(([k, l]) => (
        <button key={k} type="button" className="chip" aria-pressed={cur === k} onClick={() => set(k)}>
          {l}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">{tr("Who buys business software")}</div>
          <h1>{tr("Industries")}</h1>
          <p className="mute small">
            {tr(
              "Share of companies and what they can spend (value added per company, against the average), EU-27 2022 (Eurostat): a reference for choosing who to build for.",
            )}
          </p>
        </div>
      </div>
      <section className="card stack" style={{ gap: 8, marginBottom: 10 }} data-industries-briefing="">
        <b>{tr("Your industries")}</b>
        {mine.length ? (
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            {mine.map((r) => {
              const blocked = [...new Set(r.mine.flatMap((p) => p.blocked))];
              const soon = r.rules.some((x) => x.state === "soon");
              return (
                <button key={r.id} type="button" className="chip" aria-pressed={r.id === sel.id} onClick={() => setSel(r.id)}>
                  <span aria-hidden="true">{r.icon}</span> {tr(r.l)}{" "}
                  <span className="mute">{tr("· {{n}} of yours", { n: r.mine.length })}</span>{" "}
                  {blocked.length ? (
                    <Pill k="bad">{tr("Needs {{v0}}", { v0: blocked.map((f) => tr(f)).join(", ") })}</Pill>
                  ) : (
                    <>
                      <Pill k="good">{tr("Meets the rules")}</Pill>
                      {soon && <Pill k="warn">{tr("Rules coming")}</Pill>}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="small mute" style={{ margin: 0 }}>
            {tr("No business products yet.")}
          </p>
        )}
      </section>
      <div className="stack" style={{ gap: 8, marginBottom: 10 }}>
        {chips(tr("Industry group"), grp, setGrp, [
          ["all", tr("All industries")],
          ["Industry and construction", tr("Industry and construction")],
          ["Services", tr("Services")],
        ])}
        {chips(tr("Rules"), rf, setRf, [
          ["any", tr("Any rules")],
          ["now", tr("Rules in force")],
          ["soon", tr("Rules coming")],
          ["none", tr("No rules yet")],
        ])}
      </div>
      <div className="grid ind-body" style={{ gridTemplateColumns: "minmax(0, 1.7fr) minmax(0, 1fr)", alignItems: "start" }}>
        <div className="card scroll">
          <table className="table indtable">
            <caption className="sr-only">{tr("Industries: who buys business software")}</caption>
            <thead>
              <tr>
                {cols.map(([k, l]) => (
                  <th key={k} scope="col" aria-sort={sort === k ? (k === "l" ? "ascending" : "descending") : "none"}>
                    <button type="button" className="linkbtn" onClick={() => setSort(k)} title={tr("Sort by {{v0}}", { v0: l })}>
                      {l}
                      {sort === k ? (k === "l" ? " ▲" : " ▼") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className={r.id === sel.id ? "ind-sel" : undefined}>
                  <th scope="row" style={{ textAlign: "left" }}>
                    <button type="button" className="linkbtn" aria-pressed={r.id === sel.id} onClick={() => setSel(r.id)}>
                      <span aria-hidden="true">{r.icon}</span> {tr(r.l)}
                    </button>
                    {r.mine.length ? <span className="small mute"> {tr("· {{n}} of yours", { n: r.mine.length })}</span> : null}
                  </th>
                  {(["share", "value", "market"] as const).map((k) => (
                    <td key={k}>
                      <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "nowrap" }}>
                        <span className="num" style={{ minWidth: 46 }}>
                          {k === "value" ? `${r.value.toFixed(2)}×` : pct(r[k])}
                        </span>
                        <div style={{ flex: 1, minWidth: 34 }}>
                          <Bar v={(100 * r[k]) / max[k]} />
                        </div>
                      </div>
                    </td>
                  ))}
                  <td className="num">{r.now ? r.now : <span className="mute">{tr("None")}</span>}</td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={cols.length} className="mute">
                    {tr("No industry matches these filters.")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <p className="small mute" style={{ marginTop: 8 }}>
            {tr(
              "Market size: the industry's share of all the value added (share of companies × spending power), roughly what all of them together can spend. Spending power also scales the price a business product can ask there.",
            )}
          </p>
        </div>
        <IndDetail r={sel} y={y} />
      </div>
    </>
  );
}

function IndDetail({ r, y }: { r: IndRow; y: number }) {
  return (
    <aside className="card stack" aria-label={tr("About {{v0}}", { v0: tr(r.l) })}>
      <div>
        <div className="eyebrow">
          {tr("NACE section {{v0}}", { v0: r.nace })} · {tr(r.group)}
        </div>
        <h3 style={{ margin: "2px 0 0" }}>
          <span aria-hidden="true">{r.icon}</span> {tr(r.l)}
        </h3>
      </div>
      <dl className="small" style={{ margin: 0, display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 10px" }}>
        <dt className="mute">{tr("Share of companies")}</dt>
        <dd style={{ margin: 0 }}>{tr("{{v0}}: the share of buyers a product built for it can reach", { v0: pct(r.share) })}</dd>
        <dt className="mute">{tr("Spending power")}</dt>
        <dd style={{ margin: 0 }}>{tr("{{v0}}× the average company: prices scale by it", { v0: r.value.toFixed(2) })}</dd>
        <dt className="mute">{tr("Market size")}</dt>
        <dd style={{ margin: 0 }}>{tr("{{v0}} of what all companies spend", { v0: pct(r.market) })}</dd>
      </dl>
      <div>
        <h4 style={{ margin: "4px 0" }}>{tr("Rules to sell there")}</h4>
        {r.rules.length ? (
          <ol className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {r.rules.map((x) => (
              <li key={x.l} style={{ marginBottom: 6 }}>
                <b className="num">{x.from}</b> {tr(x.l)} <Pill k={ruleKind(x.state)}>{ruleLabel(x.state, x.from)}</Pill>
                <div className="mute">
                  {x.f
                    ? tr("Your product must ship “{{f}}” to keep winning customers there.", { f: tr(x.f) })
                    : tr("No extra work in the game: a rule you'd meet anyway.")}
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="small mute" style={{ margin: 0 }}>
            {tr("No special rules for software suppliers by {{y}}.", { y })}
          </p>
        )}
      </div>
      <div>
        <h4 style={{ margin: "4px 0" }}>{tr("Your products here")}</h4>
        {r.mine.length ? (
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {r.mine.map((p) => (
              <li key={p.id}>
                <button type="button" className="alink" onClick={() => openDeep("products", {}, p.id)}>
                  {tx(p.name)}
                </button>{" "}
                {p.blocked.length ? (
                  <Pill k="bad">{tr("Can't sell yet: needs {{v0}}", { v0: p.blocked.map((f) => tr(f)).join(", ") })}</Pill>
                ) : (
                  <Pill k="good">{tr("Meets the rules")}</Pill>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="small mute" style={{ margin: 0 }}>
            {tr("None yet. When you start a business product, you choose the industry it's built for.")}
          </p>
        )}
      </div>
    </aside>
  );
}
