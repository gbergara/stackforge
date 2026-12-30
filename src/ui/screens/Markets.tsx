import { fmtMoney, ownPct } from "../../engine/core";
import { dateLoc } from "../../engine/core";
import { numLoc } from "../../engine/core";
import { tr, tx } from "../../i18n";
// [M134] Finance → Markets: the four exchanges, your listed shares and your own index funds.
import { useState } from "react";
import type { GameState } from "../../engine";
import { year } from "../../engine";
import {
  EXCHANGES,
  exById,
  ensureMarket,
  change,
  marketCap,
  offerRoom,
  myStakeValue,
  fundamental,
  portValue,
  homeExchange,
  LOCKUP,
  type ExId,
} from "../../engine/market";
import { hqCountry } from "../../engine/ledger";
import { dispatch } from "../store";
import { Chart, Kpi, Pill } from "../kit";
import { fmt$ } from "../../engine/core";
import { StatBars, scale } from "../statbars";

const pct = (x: number) => `${x >= 0 ? "+" : "−"}${Math.abs(x * 100).toFixed(1)}%`;
const pts = (v: number) => Math.round(v).toLocaleString(numLoc());
/** A share price: cents under €100. */
const px = (v: number) => (v < 100 ? fmtMoney(v, 2) : fmt$(Math.round(v)));

export function Markets({ s }: { s: GameState }) {
  const m = s.mkt && EXCHANGES.every((e) => s.mkt?.lvl[e.id]) ? s.mkt : ensureMarket(structuredClone(s));
  const [amt, setAmt] = useState(1000),
    [ex, setEx] = useState<ExId>("nasdaq"),
    [sell, setSell] = useState(10),
    [raise, setRaise] = useState(10_000_000),
    [bb, setBb] = useState(1_000_000);
  const k = s.stock,
    yr = year(s);
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="gear">
        {EXCHANGES.map((e) => {
          const h = m.hist[e.id],
            w = change(h, 1),
            y1 = change(h, 52);
          const on = yr >= e.from;
          return (
            <div key={e.id} className="gitem" aria-current={k?.ex === e.id}>
              <span className="brand2">
                {tx(e.name)} · {tx(e.city)}
              </span>
              <b>{e.index}</b>
              <span className="small mute gnote" title={tx(e.note)}>
                {tx(e.note)}
              </span>
              {on ? (
                <>
                  <div className="row between">
                    <span className="num" style={{ fontSize: 20 }}>
                      {pts(m.lvl[e.id])}
                    </span>
                    <span className={"num small " + (w >= 0 ? "good" : "bad")}>{tr("{{v}} week", { v: pct(w) })}</span>
                  </div>
                  {h.length > 2 && (
                    <Chart
                      h={70}
                      fmt={pts}
                      lo={Math.min(...h.slice(-104).map((x) => x[1])) * 0.95}
                      series={[{ v: h.slice(-104).map((x) => x[1]), c: y1 >= 0 ? "var(--good)" : "var(--bad)", name: e.index, area: true }]}
                    />
                  )}
                  <span className={"small " + (y1 >= 0 ? "good" : "bad")}>{tr("{{v0}} over the last year", { v0: pct(y1) })}</span>
                </>
              ) : (
                <span className="small dim">{tr("Opens in {{from}}", { from: e.from })}</span>
              )}
              {!k && s.company && (
                <button
                  className="btn sm ghost"
                  aria-pressed={(s.ipoEx ?? homeExchange(hqCountry(s), year(s))) === e.id}
                  onClick={() => dispatch({ t: "ipoEx", ex: e.id })}
                >
                  {(s.ipoEx ?? homeExchange(hqCountry(s), year(s))) === e.id ? tr("Your IPO lists here") : tr("List here at the IPO")}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {k ? (
        <div className="card stack" style={{ gap: 12 }}>
          <div className="cardh">
            <h3>{tr("{{ticker}} on the {{name}}", { ticker: k.ticker, name: exById(k.ex).name })}</h3>
            <span className="mute small">
              {tr("listed {{v0}} months ago at {{v1}}", { v0: Math.round((s.day - k.ipoDay) / 30.4), v1: px(k.ipoPrice) })}
            </span>
          </div>
          <div className="kpis">
            <Kpi
              l={tr("Share price")}
              v={px(k.price)}
              sub={tr("{{v0}} this week · {{v1}} since the IPO", { v0: pct(change(k.hist, 1)), v1: pct(k.price / k.ipoPrice - 1) })}
            />
            <Kpi
              l={tr("Market value")}
              v={fmt$(Math.round(marketCap(s)))}
              sub={tr("{{v0}}M shares", { v0: (k.shares / 1e6).toFixed(1) })}
            />
            <Kpi
              l={tr("Your stake")}
              v={fmt$(Math.round(myStakeValue(s)))}
              sub={tr("{{v0}}% of the company", { v0: ownPct(s.cap?.[0]?.pct ?? 0) })}
            />
            <Kpi l={tr("Fair value (ARR × multiple)")} v={px(fundamental(s))} sub={tr("the price drifts toward it")} />
          </div>
          {k.hist.length > 2 && (
            <Chart
              h={150}
              fmt={px}
              lo={Math.min(...k.hist.slice(-260).map((x) => x[1])) * 0.9}
              series={[{ v: k.hist.slice(-260).map((x) => x[1]), c: "var(--acc)", name: k.ticker, area: true }]}
            />
          )}
          <div className="row between small">
            <span>
              {tr("Next results:")}{" "}
              <b>
                {new Date(+new Date(s.start) + k.nextEarn * 864e5).toLocaleDateString(dateLoc(), {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              </b>
            </span>
            {k.lastQ && (
              <span>
                {tr("Last results: {{v0}} revenue vs {{v1}} expected", { v0: fmt$(k.lastQ.rev), v1: fmt$(Math.round(k.lastQ.cons)) })}{" "}
                <span className={k.lastQ.move >= 0 ? "good" : "bad"}>{tr("({{v0}} on the day)", { v0: pct(k.lastQ.move) })}</span>
              </span>
            )}
          </div>
          <div className="grid2" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 10 }}>
            <div className="gitem stack" style={{ gap: 6 }}>
              <b>{tr("Sell some of your shares")}</b>
              <span className="small mute">
                {s.day < k.lockUntil
                  ? tr("Locked up for {{v0}} more days ({{LOCKUP}} days after the IPO).", { v0: k.lockUntil - s.day, LOCKUP })
                  : tr("Sold at 3% under the price, taxed on the gain, into your personal account.")}
              </span>
              <label className="row small" style={{ gap: 6 }}>
                <input type="range" min={1} max={100} value={sell} onChange={(e) => setSell(+e.target.value)} />{" "}
                {tr("{{sell}}% of your stake ≈ {{v1}}", { sell, v1: fmt$(Math.round(((myStakeValue(s) * sell) / 100) * 0.97)) })}
              </label>
              <button
                className="btn sm primary"
                disabled={s.day < k.lockUntil}
                onClick={() => dispatch({ t: "sellShares", pct: sell / 100 })}
              >
                {tr("Sell")}
              </button>
            </div>
            <div className="gitem stack" style={{ gap: 6 }}>
              <b>{tr("Buy back shares")}</b>
              <span className="small mute">{tr("The company spends cash on its own shares. Fewer shares: your stake grows.")}</span>
              <input
                type="number"
                aria-label={tr("Buy back shares")}
                min={0}
                step={100000}
                value={bb}
                onChange={(e) => setBb(+e.target.value)}
              />
              <button className="btn sm" disabled={bb > s.cash || bb <= 0} onClick={() => dispatch({ t: "buyback", amt: bb })}>
                {tr("Buy back {{v0}}", { v0: fmt$(bb) })}
              </button>
            </div>
            <div className="gitem stack" style={{ gap: 6 }}>
              <b>{tr("Issue new shares")}</b>
              <span className="small mute">
                {tr("Raise cash at 5% under the price. Everyone's stake shrinks. Up to {{v0}} now: under 20% more shares a year.", {
                  v0: fmt$(offerRoom(s).cash),
                })}
              </span>
              <input
                type="number"
                aria-label={tr("Issue new shares")}
                min={0}
                step={1000000}
                value={raise}
                onChange={(e) => setRaise(+e.target.value)}
              />
              <button
                className="btn sm"
                disabled={raise <= 0 || raise > offerRoom(s).cash}
                onClick={() => dispatch({ t: "offering", amt: raise })}
              >
                {tr("Raise {{v0}}", { v0: fmt$(raise) })}
              </button>
            </div>
            <div className="gitem stack" style={{ gap: 6 }}>
              <b>{tr("Dividend")}</b>
              <span className="small mute">
                {tr("A share of each profitable quarter, paid on results day. Your part lands in your personal account after tax.")}
              </span>
              <div className="seg" role="group" aria-label={tr("Dividend")}>
                {[0, 0.1, 0.25, 0.5].map((v) => (
                  <button key={v} aria-pressed={k.div === v} onClick={() => dispatch({ t: "dividend", v })}>
                    {v ? `${v * 100}%` : tr("None")}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Your company isn't listed")}</h3>
          <p className="small mute">
            {tr(
              "Going public is the last funding round (Finance → Investors). You list on {{name}} unless you pick another exchange above. After the IPO your shares trade every day: their price follows the company's revenue, the market and each quarter's results.",
              { name: exById(s.ipoEx ?? homeExchange(hqCountry(s), year(s))).name },
            )}
          </p>
        </div>
      )}

      <div className="card stack" style={{ gap: 10 }}>
        <div className="cardh">
          <h3>{tr("Your own investments")}</h3>
          <span className="mute small">
            {tr("index funds from your personal account · worth {{v0}}", { v0: fmt$(Math.round(portValue(s))) })}
          </span>
        </div>
        {Object.entries(s.port ?? {}).map(([id, p]) => {
          const v = p.units * m.lvl[id as ExId],
            g = p.cost > 0 ? v / p.cost - 1 : 0;
          return (
            <div key={id} className="row between small">
              <span>{tr("{{index}} fund", { index: exById(id).index })}</span>
              <StatBars
                compact
                stats={[
                  { l: tr("Value"), v: scale(v, 0, Math.max(v, p.cost) * 1.2), txt: fmt$(Math.round(v)), good: true },
                  {
                    l: tr("Gain"),
                    v: scale(g, -0.5, 0.5),
                    txt: pct(g),
                    good: true,
                    tip: tr("You put in {{v0}}", { v0: fmt$(Math.round(p.cost)) }),
                  },
                ]}
              />
              <button className="btn sm ghost" onClick={() => dispatch({ t: "investIndex", ex: id, amt: -1e12 })}>
                {tr("Sell all")}
              </button>
            </div>
          );
        })}
        <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
          <select aria-label={tr("Index fund")} value={ex} onChange={(e) => setEx(e.target.value as ExId)} style={{ width: "auto" }}>
            {EXCHANGES.filter((e) => yr >= e.from).map((e) => (
              <option key={e.id} value={e.id}>
                {e.index}
              </option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            step={100}
            value={amt}
            onChange={(e) => setAmt(+e.target.value)}
            style={{ width: 120 }}
            aria-label={tr("Amount")}
          />
          <button className="btn sm primary" disabled={amt <= 0 || amt > s.savings} onClick={() => dispatch({ t: "investIndex", ex, amt })}>
            {tr("Invest {{v0}}", { v0: fmt$(amt) })}
          </button>
          {s.port?.[ex] && (
            <button className="btn sm" onClick={() => dispatch({ t: "investIndex", ex, amt: -amt })}>
              {tr("Sell {{v0}}", { v0: fmt$(amt) })}
            </button>
          )}
        </div>
        <p className="tiny dim">
          {tr(
            "A fund follows its index exactly, with a 0.5% fee to buy and to sell. Gains are taxed at {{v0}}% when you sell. Your account has {{v1}}.",
            { v0: 21, v1: fmt$(Math.round(s.savings)) },
          )}
        </p>
      </div>
      {k && <Pill k="acc">{tr("Prices move every trading day; weekends are shut.")}</Pill>}
    </div>
  );
}
