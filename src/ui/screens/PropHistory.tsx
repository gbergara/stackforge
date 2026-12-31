import { tr, tx } from "../../i18n";
import { useState } from "react";
import { fmt$, shortDate, year, type GameState } from "../../engine";
import type { PropRec } from "../../engine/prophist";
import { Chart } from "../kit";
import { say } from "../../i18n/messages";
import type { Estimate } from "../../engine/valuation";

const pct = (c: number) => {
  const v = Math.abs(c) * 100;
  return v < 0.5 ? "±0%" : `${c > 0 ? "+" : "−"}${v < 1 ? v.toFixed(1) : Math.round(v)}%`;
};

/** One property's story: its value (or rent) over time and what happened to it. */
export function PropHistory({ s, id, open: start = false }: { s: GameState; id: string; open?: boolean }) {
  const r = s.propHist?.[id],
    [open, setOpen] = useState(start);
  if (!r) return null;
  const owned = r.kind === "office" ? !!r.snap?.own : r.kind !== "cowork";
  const unit = r.kind === "cowork" ? tr("desks a month") : r.kind === "office" && !r.snap?.own ? tr("rent a month") : "value";
  const vals = r.vals,
    first = vals[0]?.[1] ?? 0,
    last = vals[vals.length - 1]?.[1] ?? 0,
    ch = first ? last / first - 1 : 0;
  if (!open)
    return (
      <button className="btn sm ghost" onClick={() => setOpen(true)}>
        {tr("History ({{length}})", { length: r.ev.length })}
      </button>
    );
  return (
    <div className="stack" style={{ gap: 8, borderTop: "1px solid var(--line)", paddingTop: 8 }}>
      <div className="row between small">
        <b>{tr("History{{v0}}", { v0: r.closed != null ? tr(" (closed)") : "" })}</b>
        <span className="mute">
          {vals.length > 1 ? `${unit}: ${fmt$(first)} → ${fmt$(last)} (${pct(ch)})` : ""}
          <button className="btn sm ghost" onClick={() => setOpen(false)}>
            {tr("Hide")}
          </button>
        </span>
      </div>
      <Result s={s} r={r} owned={owned} />
      {vals.length > 2 && (
        <Chart
          h={110}
          series={[{ v: vals.map((x) => x[1]), c: owned ? "var(--good)" : "var(--info)", name: unit, area: true }]}
          fmt={fmt$}
          xl={(i) => (vals[i] ? `${shortDate(s, vals[i][0])} ${year(s, vals[i][0])}` : "")}
        />
      )}
      <ol className="small" style={{ margin: 0, paddingLeft: 0, listStyle: "none", display: "grid", gap: 3 }}>
        {r.ev
          .slice()
          .reverse()
          .map((e, i) => (
            <li key={i} className="row" style={{ gap: 10 }}>
              <span className="dim num" style={{ minWidth: 92 }}>
                {shortDate(s, e.d)} {year(s, e.d)}
              </span>
              <span>{tx(e.t)}</span>
            </li>
          ))}
      </ol>
    </div>
  );
}

/** Places you no longer have: sold, given up, moved out of. */
export function PropArchive({ s, kinds }: { s: GameState; kinds: PropRec["kind"][] }) {
  const gone = Object.values(s.propHist ?? {})
    .filter((r) => r.closed != null && kinds.includes(r.kind))
    .sort((a, b) => (b.closed ?? 0) - (a.closed ?? 0));
  const [sel, setSel] = useState("");
  if (!gone.length) return null;
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <div className="cardh">
        <h3>{tr("Past {{v0}}", { v0: kinds.includes("office") ? "offices" : tr("homes and rentals") })}</h3>
        <span className="mute small">{gone.length}</span>
      </div>
      {gone.map((r) => (
        <div key={r.id} className="stack" style={{ gap: 4 }}>
          <div className="row between small">
            <span>
              <b>{tx(r.name)}</b>{" "}
              <span className="dim">
                · {shortDate(s, r.ev[0]?.d ?? 0)} {year(s, r.ev[0]?.d ?? 0)} – {shortDate(s, r.closed!)} {year(s, r.closed!)}
              </span>
            </span>
            <button className="btn sm ghost" onClick={() => setSel(sel === r.id ? "" : r.id)}>
              {sel === r.id ? tr("Hide") : tr("History")}
            </button>
          </div>
          {sel === r.id && <PropHistory s={s} id={r.id} open />}
        </div>
      ))}
    </div>
  );
}

/** Today's estimate, with the factors behind it. */
export function ValueBox({ val, paid }: { val: Estimate; paid?: number }) {
  const [open, setOpen] = useState(false);
  const ch = paid ? val.value / paid - 1 : 0;
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div className="row between small">
        <span className="mute">{tr("Estimated value")}</span>
        <span>
          <b className="num">{fmt$(val.value)}</b>
          {paid ? <span className={"num " + (ch >= 0 ? "good" : "bad")}> {tr("{{v0}} vs paid", { v0: pct(ch) })}</span> : null}{" "}
          <button className="btn sm ghost" onClick={() => setOpen(!open)}>
            {open ? tr("Hide") : tr("Why")}
          </button>
        </span>
      </div>
      {open && (
        <div className="stack tiny" style={{ gap: 2 }}>
          <div className="row between">
            <span className="mute">{tr("Market price for its size and area")}</span>
            <span className="num">{fmt$(val.base)}</span>
          </div>
          {val.parts.map((p) => (
            <div key={p.l.key} className="row between" title={say(p.why)}>
              <span className="mute">
                {say(p.l)} <span className="dim">· {say(p.why)}</span>
              </span>
              <span className={"num " + (p.f >= 1 ? "good" : "bad")}>×{p.f.toFixed(2)}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Did it make money? Everything the place cost and earned, and the bottom line. */
function Result({ s, r, owned }: { s: GameState; r: PropRec; owned: boolean }) {
  const cf = r.cf,
    closed = r.closed != null;
  if (r.kind === "home") return null;
  if (!cf || (cf.part && closed && !cf.run && !cf.back)) {
    // tracked before money was recorded per property: the price change is all we know
    const bought = r.ev.find((e) => /^Bought/.test(e.t))?.v,
      end = r.vals[r.vals.length - 1]?.[1];
    if (!owned || !bought || !end) return null;
    const be = r.ev.find((e) => /^Bought/.test(e.t))!,
      mort = +(be.t.match(/mortgage (?:of )?€([\d,]+)/)?.[1]?.replace(/,/g, "") ?? 0),
      back = r.ev.find((e) => /^Sold/.test(e.t))?.v;
    if (closed && back != null && r.kind === "office") {
      const put = bought - mort + bought * 0.1,
        n = back - put;
      return (
        <div className="stack small" style={{ gap: 2, background: "var(--panel2)", borderRadius: 8, padding: "8px 10px" }}>
          <div className="row between">
            <b>{tr("Cash in, cash out")}</b>
            <b className={"num " + (n >= 0 ? "good" : "bad")}>
              {n >= 0 ? "+" : "−"}
              {fmt$(Math.abs(Math.round(n)))}
            </b>
          </div>
          <div className="row between">
            <span className="mute">
              {tr("Put in: {{v0}} down payment + ≈{{v1}} taxes and notary", {
                v0: fmt$(bought - mort),
                v1: fmt$(Math.round(bought * 0.1)),
              })}
            </span>
            <span className="num">−{fmt$(Math.round(put))}</span>
          </div>
          <div className="row between">
            <span className="mute">
              {tr("Got back: sale {{v0}} − 5% agency and notary − {{v1}} mortgage still owed", {
                v0: fmt$(end),
                v1: fmt$(Math.max(0, Math.round(end * 0.95 - back))),
              })}
            </span>
            <span className="num good">+{fmt$(back)}</span>
          </div>
          <span className="dim tiny">
            {tr(
              "Not included (not recorded before this update): the monthly mortgage payments and upkeep, and any rent tenants paid you. Each mortgage payment also paid down the loan, which is why less was owed at the sale.",
            )}
          </span>
        </div>
      );
    }
    return (
      <div className="small mute">
        {tr("Price {{v0}} → {{v1}} (", { v0: fmt$(bought), v1: fmt$(end) })}
        <span className={end >= bought ? "good" : "bad"}>
          {end >= bought ? "+" : "−"}
          {fmt$(Math.abs(end - bought))}
        </span>
        {tr(
          "). The full result (taxes, mortgage, upkeep, rent received) isn't known: this place {{v0}} before the game tracked money per property.",
          { v0: closed ? "closed" : tr("was bought") },
        )}
      </div>
    );
  }
  const o = r.kind === "office" || r.kind === "cowork" ? s.offices.find((x) => "o:" + x.id === r.id) : undefined,
    pr = r.kind === "rental" ? (s.props ?? []).find((x) => "p:" + x.id === r.id) : undefined;
  const loanBal = o?.loan?.bal ?? pr?.loan?.bal ?? 0,
    worth = !closed && owned && !cf.part ? (o?.value ?? pr?.value ?? 0) - loanBal : 0;
  const net = cf.inc + cf.back + worth - cf.up - cf.reno - cf.run;
  const rows: [string, number, string?][] = [
    [owned ? tr("Paid upfront (down payment, taxes and notary)") : tr("Deposit paid"), -cf.up],
    [tr("Renovations"), -cf.reno],
    [
      owned
        ? r.kind === "rental"
          ? tr("Mortgage, owner costs and tax on the rent")
          : tr("Mortgage payments and upkeep")
        : r.kind === "cowork"
          ? tr("Desk fees")
          : tr("Rent paid"),
      -cf.run,
    ],
    [r.kind === "rental" ? tr("Rent from tenants") : tr("Rent from tenants and sublets"), cf.inc],
    [owned ? tr("Sale, after repaying the mortgage") : tr("Deposit back"), cf.back],
  ];
  if (worth) rows.push([tr("Worth today, minus the mortgage left (if you sold now, before fees)"), worth, "est."]);
  const verdict = cf.part
    ? tr("Net cash since {{v0}} {{v1}}: {{v2}}{{v3}}", {
        v0: shortDate(s, cf.from),
        v1: year(s, cf.from),
        v2: net >= 0 ? "+" : "−",
        v3: fmt$(Math.abs(net)),
      })
    : !owned && !cf.inc
      ? tr("Cost of having it: {{v0}}", { v0: fmt$(-net) })
      : `${net >= 0 ? tr("Profit") : tr("Loss")}${closed ? "" : tr(" so far")}: ${net >= 0 ? "+" : "−"}${fmt$(Math.abs(net))}`;
  return (
    <div className="stack small" style={{ gap: 2, background: "var(--panel2)", borderRadius: 8, padding: "8px 10px" }}>
      <div className="row between">
        <b>{closed ? tr("Result") : tr("Result so far")}</b>
        <b className={"num " + (!owned && !cf.inc ? "" : net >= 0 ? "good" : "bad")}>{verdict}</b>
      </div>
      {rows
        .filter(([, v]) => Math.round(v))
        .map(([l, v, n]) => (
          <div key={l} className="row between">
            <span className="mute">
              {l}
              {n ? <span className="dim"> ({n})</span> : null}
            </span>
            <span className={"num " + (v >= 0 ? "good" : "")}>
              {v >= 0 ? "+" : "−"}
              {fmt$(Math.abs(Math.round(v)))}
            </span>
          </div>
        ))}
      {cf.part && (
        <span className="dim tiny">
          {tr(
            "This place was {{v0}} before the game tracked money per property: the purchase and earlier months aren't included, so this isn't the full profit.",
            { v0: owned ? "bought" : "taken" },
          )}
        </span>
      )}
    </div>
  );
}
