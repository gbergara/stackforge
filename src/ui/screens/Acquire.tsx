// [M114] Buying companies: the deal market, due diligence, and the companies you own.
import { dispatch } from "../store";
import { fmt$, shortDate, type GameState } from "../../engine";
import { ddCost, subValue, worth, PREMIUM, MERGE_MAX } from "../../engine/acquisitions";
import { fmtRev, rankAtRev, myRevenue, fmtRank } from "../../engine/ranking";
import { Pill, openDeep } from "../kit";
import { Flag } from "../face";

const pc = (v: number) => `${v >= 0 ? "" : "−"}${Math.abs(Math.round(v * 100))}%`;

export function Acquire({ s }: { s: GameState }) {
  const deals = s.world?.deals ?? [], my = myRevenue(s).ttm;
  return <div className="stack" style={{ gap: 14 }}>
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row between"><h3>Merge in or keep as a subsidiary?</h3><span className="small mute">You can decide later: a subsidiary can be merged in or sold at any time</span></div>
      <div className="grid g2">
        <div className="gitem stack" style={{ gap: 4 }}><b>Merge in</b>
          <span className="small">Its products become <b>your products</b>: you set prices and priorities, and your teams build, run and market them. Its people become <b>your staff</b>, in a team of their own, on your payroll.</span>
          <span className="tiny good">+ Full control; products grow with your marketing, reputation and engineering; people you can move to other work.</span>
          <span className="tiny warn">− You manage everything; morale starts low and acquired people quit twice as often for two years; services revenue (≈15%) ends; up to {MERGE_MAX} people.</span></div>
        <div className="gitem stack" style={{ gap: 4 }}><b>Keep as a subsidiary</b>
          <span className="small">It keeps <b>running on its own</b> under its own management. You own it: its revenue and costs land in your books every month, and it counts toward your rank.</span>
          <span className="tiny good">+ No work for you; any size, even big ranked firms; easy to sell later (buyers pay ≈90% of its value).</span>
          <span className="tiny warn">− No control: it grows (or shrinks) at its own pace; you can't use its people or products; a −6 point margin hit in the first year while it integrates.</span></div>
      </div>
    </div>
    <div className="card stack" style={{ gap: 8 }}>
      <div className="row between"><h3>Companies for sale</h3><span className="small mute">Business account: <b>{fmt$(s.cash)}</b> · new companies come up every month</span></div>
      <p className="small mute">Price = revenue × today's software multiple × growth, plus a ≈{Math.round(PREMIUM * 100)}% premium for control. Most acquisitions underdeliver: the first year carries integration costs.</p>
      <div className="alert tip"><div /><div><b>Due diligence: check before you pay</b><p>The <b>margin</b> is the share of revenue a company keeps as profit. The seller only tells you a range, and prices the company on its middle, but the real margin can be anywhere in it, sometimes near the bottom. <b>Due diligence</b> means your accountants and lawyers go through their books: it costs 1% of the price (at least €5,000) and shows the real margin, and how many years of profit would pay the price back. A good margin: buy with confidence. A poor or negative one: walk away, having spent 1% instead of the whole price. Sellers know more than buyers (Akerlof's "market for lemons"), so buying unchecked tends to mean overpaying.</p></div></div>
      {!deals.length && <p className="small mute">Nothing on the market right now. Check back next month.</p>}
      <div className="grid g2">{deals.map((d) => { const after = my + d.rev, short = s.cash < d.price, yrs = d.margin > 0 ? d.price / Math.max(1, d.rev * d.margin) : Infinity;
        return <div key={d.id} className="gitem" style={{ display: "grid", gap: 6 }}>
          <div className="row between"><b>{d.cc && <Flag cc={d.cc} />} {d.name}</b>{d.firm ? <Pill k="info">ranked firm</Pill> : <span className="dim tiny">offer open until {shortDate(s, d.expires)}</span>}</div>
          <div className="small mute">{d.what}{d.city ? ` · ${d.city}` : ""}</div>
          <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}>
            <span>Revenue <b className="num">{fmtRev(d.rev)}</b>/yr</span><span>Growth <b className={d.g >= 0 ? "good" : "bad"}>{pc(d.g)}</b></span>
            <span>Margin <b className={d.dd ? (d.margin >= 0 ? "good" : "bad") : ""}>{d.dd ? pc(d.margin) : `${pc(d.lo)} to ${pc(d.hi)}`}</b>{d.dd ? <span className="tiny good"> ✓ checked</span> : <span className="tiny dim" title="What the seller claims. The real margin is somewhere in this range: due diligence tells you where"> claimed by the seller · real one unknown</span>}</span>
            <span>{d.heads} people · {d.products} product{d.products === 1 ? "" : "s"}</span></div>
          <div className="small">Price <b className="num">{fmt$(d.price)}</b> <span className="dim">({(d.price / Math.max(1, d.rev)).toFixed(1)}× revenue{d.dd && Number.isFinite(yrs) ? `, pays back in ≈${yrs.toFixed(0)} years of profit` : ""})</span></div>
          <div className="tiny mute">With it: {fmtRev(after)} a year · world rank ≈{fmtRank(Math.round(rankAtRev(s, after)))}</div>
          <div className="row" style={{ gap: 6 }}>
            {!d.dd && <button className="btn sm" disabled={s.cash < ddCost(d)} onClick={() => dispatch({ t: "dueDiligence", id: d.id })} title="Your accountants and lawyers go through their books: you learn the real margin before you decide">Check the books (due diligence) · {fmt$(ddCost(d))}</button>}
            <button className="btn sm primary" disabled={short} onClick={() => dispatch({ t: "buyCompany", id: d.id, merge: true })} title={d.heads > MERGE_MAX ? "" : "Its products become yours and its people join you, in a team of their own"} style={{ display: d.heads > MERGE_MAX ? "none" : undefined }}>Buy and merge in · {fmt$(d.price)}</button>
            <button className="btn sm" disabled={short} onClick={() => dispatch({ t: "buyCompany", id: d.id })} title="It keeps running on its own: you get its profit (or loss) every month">Buy as a subsidiary</button>
            {short && <span className="tiny warn">{fmt$(d.price - s.cash)} short: raise money or take a loan (Finance)</span>}</div>
        </div>; })}</div>
    </div>

    <Subsidiaries s={s} />
    <p className="tiny dim">Worth = revenue × the software multiple of the day ({fmtRev(worth(s, 1e6, 0, 0.2))} per €1M of revenue at 20% margin, no growth). Goodwill is written off over 10 years in your P&amp;L. Formulas: Engine → Buying companies.</p>
  </div>;
}

/** [M118] Your subsidiaries: also under Company → Subsidiaries. */
export function Subsidiaries({ s, buy }: { s: GameState; buy?: boolean }) {
  const subs = s.subs ?? [];
  const total = subs.reduce((a, x) => a + x.rev, 0), profit = subs.reduce((a, x) => a + x.rev * (x.margin - (s.day - x.since < 365 ? 0.06 : 0)), 0);
  return <div className="stack" style={{ gap: 10 }}>
    {buy && <div className="card row between"><span className="small">{subs.length ? <>{subs.length} subsidiar{subs.length === 1 ? "y" : "ies"} · <b>{fmtRev(total)}</b> revenue a year · <b className={profit >= 0 ? "good" : "bad"}>{fmt$(Math.round(profit / 12))}</b> profit a month</> : "Companies you buy and keep running on their own show up here. Each can be merged in or sold at any time."}</span>
      <button className="btn sm" onClick={() => openDeep("world", { world: "buy" })}>Companies for sale</button></div>}
    <div className="card pad0"><div style={{ padding: "10px 12px" }} className="row between"><h3>Your companies</h3><span className="small mute">Their revenue, staff and products count toward your rank and stage · merge one in or sell it whenever you like</span></div>
      {!subs.length ? <p className="small mute" style={{ padding: "0 12px 12px" }}>None yet.</p> : <table className="table"><thead><tr><th>Company</th><th className="r">Revenue/yr</th><th className="r">Growth</th><th className="r">Margin</th><th className="r">People</th><th className="r">Profit so far</th><th className="r">Paid</th><th className="r">Worth now</th><th></th></tr></thead><tbody>
        {subs.map((x) => { const v = subValue(s, x), young = s.day - x.since < 365; return <tr key={x.id}>
          <td><b>{x.cc && <Flag cc={x.cc} />} {x.name}</b><div className="tiny mute">{x.what} · since {shortDate(s, x.since)}{young ? " · integrating (−6 pts margin)" : ""}</div></td>
          <td className="r num">{fmtRev(x.rev)}</td><td className={"r num " + (x.g >= 0 ? "good" : "bad")}>{pc(x.g)}</td><td className={"r num " + (x.margin - (young ? 0.06 : 0) >= 0 ? "" : "bad")}>{pc(x.margin - (young ? 0.06 : 0))}</td>
          <td className="r num">{x.heads}</td><td className={"r num " + ((x.earned ?? 0) >= 0 ? "good" : "bad")}>{fmt$(Math.round(x.earned ?? 0))}</td><td className="r num">{fmt$(x.paid)}</td>
          <td className={"r num " + (v >= x.paid ? "good" : "bad")}>{fmt$(Math.round(v))}</td>
          <td className="row" style={{ gap: 4 }}>{x.heads <= MERGE_MAX && <button className="btn sm" onClick={() => dispatch({ t: "mergeSub", id: x.id })} title="Its products become yours and its people join you (they leave twice as often in the first two years)">Merge in</button>}<button className="btn sm ghost" onClick={() => dispatch({ t: "sellSub", id: x.id })} title="Buyers pay ≈90% of what it's worth">Sell · {fmt$(Math.round(v * 0.9))}</button></td></tr>; })}
      </tbody></table>}
    </div>
  </div>;
}
