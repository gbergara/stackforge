import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
// [M114] Buying companies: the deal market, due diligence, and the companies you own.
import { dispatch } from "../store";
import { fmt$, shortDate, type GameState } from "../../engine";
import { useState } from "react";
import { ddCost, subValue, worth, PREMIUM, MERGE_MAX, trimPlan, type Sub } from "../../engine/acquisitions";
import { severanceOf, titleOf } from "../../engine/people";
import { openPerson } from "../face";
import { fmtRev, rankAtRev, myRevenue, fmtRank } from "../../engine/ranking";
import { CardModal, Pill, openDeep } from "../kit";
import { DealProductDetail, DealProductsList } from "../DealProducts";
import { dealItems } from "../../engine/dealProducts";
import { Flag } from "../face";
import { OutsourcingSubs } from "../OutsourcingSubs";
import { isOutsourcingSub } from "../../engine/outsourcing";
import { FootprintReview } from "../FootprintReview";
import { SubsidiaryReviewCard } from "../SubsidiaryReview";

function pc(v: number) {
  const rounded = Math.round(v * 100);
  return `${rounded < 0 ? "−" : ""}${Math.abs(rounded)}%`;
}

export function Acquire({ s }: { s: GameState }) {
  const deals = s.world?.deals ?? [],
    my = myRevenue(s).ttm;
  const [dealProd, setDealProd] = useState<{ dealId: string; prodId: string } | null>(null);
  const openDeal = dealProd ? s.world?.deals?.find((x) => x.id === dealProd.dealId) : undefined;
  const openProd = openDeal ? dealItems(s, openDeal).find((t) => t.id === dealProd?.prodId) : undefined;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between">
          <h3>{tr("Merge in or keep as a subsidiary?")}</h3>
          <span className="small mute">{tr("You can decide later: a subsidiary can be merged in or sold at any time")}</span>
        </div>
        <div className="grid g2">
          <div className="gitem stack" style={{ gap: 4 }}>
            <b>{tr("Merge in")}</b>
            <span className="small">
              {tr("Its products become")} <b>{tr("your products")}</b>
              {tr(": you set prices and priorities, and your teams build, run and market them. Its people become")}{" "}
              <b>{tr("your staff")}</b>
              {tr(", in a team of their own, on your payroll.")}
            </span>
            <span className="tiny good">
              {tr("+ Full control; products grow with your marketing, reputation and engineering; people you can move to other work.")}
            </span>
            <span className="tiny warn">
              {tr(
                "− You manage everything; morale starts low and acquired people quit twice as often for two years; services revenue (≈15%) ends; up to {{MERGE_MAX}} people.",
                { MERGE_MAX },
              )}
            </span>
          </div>
          <div className="gitem stack" style={{ gap: 4 }}>
            <b>{tr("Keep as a subsidiary")}</b>
            <span className="small">
              {tr("It keeps")} <b>{tr("running on its own")}</b>{" "}
              {tr(
                "under its own management. You own it: its revenue and costs land in your books every month, and it counts toward your rank.",
              )}
            </span>
            <span className="tiny good">
              {tr("+ No work for you; any size, even big ranked firms; easy to sell later (buyers pay ≈90% of its value).")}
            </span>
            <span className="tiny warn">
              {tr(
                "− No control: it grows (or shrinks) at its own pace; you can't use its people or products; a −6 point margin hit in the first year while it integrates.",
              )}
            </span>
          </div>
        </div>
      </div>
      <FootprintReview s={s} />
      <div className="card stack" style={{ gap: 8 }}>
        <div className="row between">
          <h3>{tr("Companies for sale")}</h3>
          <span className="small mute">
            {tr("Business account:")} <b>{fmt$(s.cash)}</b> {tr("· new companies come up every month")}
          </span>
        </div>
        <p className="small mute">
          {tr(
            "Price = revenue × today's software multiple × growth, plus a ≈{{v0}}% premium for control. Most acquisitions underdeliver: the first year carries integration costs.",
            { v0: Math.round(PREMIUM * 100) },
          )}
        </p>
        <div className="alert tip">
          <div>
            <b>{tr("Due diligence: check before you pay")}</b>
            <p>
              {tr("The")} <b>{tr("margin")}</b>{" "}
              {tr(
                "is the share of revenue a company keeps as profit. The seller only tells you a range, and prices the company on its middle, but the real margin can be anywhere in it, sometimes near the bottom.",
              )}{" "}
              <b>{tr("Due diligence")}</b>{" "}
              {tr(
                'means your accountants and lawyers go through their books: it costs 1% of the price (at least €5,000) and shows the real margin, and how many years of profit would pay the price back. A good margin: buy with confidence. A poor or negative one: walk away, having spent 1% instead of the whole price. Sellers know more than buyers (Akerlof\'s "market for lemons"), so buying unchecked tends to mean overpaying.',
              )}
            </p>
          </div>
        </div>
        {!deals.length && <p className="small mute">{tr("Nothing on the market right now. Check back next month.")}</p>}
        <div className="grid g2">
          {deals.map((d) => {
            const after = my + d.rev,
              short = s.cash < d.price,
              yrs = d.margin > 0 ? d.price / Math.max(1, d.rev * d.margin) : Infinity;
            return (
              <div key={d.id} className="gitem" style={{ display: "grid", gap: 6 }}>
                <div className="row between">
                  <b>
                    {d.cc && <Flag cc={d.cc} />} {tx(d.name)}
                  </b>
                  {d.firm ? (
                    <Pill k="info">{tr("ranked firm")}</Pill>
                  ) : (
                    <span className="dim tiny">{tr("offer open until {{v0}}", { v0: shortDate(s, d.expires) })}</span>
                  )}
                </div>
                <div className="small mute">
                  {tx(d.what)}
                  {d.city ? ` · ${d.city}` : ""}
                </div>
                <div className="row small" style={{ gap: 12, flexWrap: "wrap" }}>
                  <span>
                    {tr("Revenue")} <b className="num">{fmtRev(d.rev)}</b>
                    {tr("/yr")}
                  </span>
                  <span>
                    {tr("Growth")} <b className={d.g >= 0 ? "good" : "bad"}>{pc(d.g)}</b>
                  </span>
                  <span>
                    {tr("Margin")}{" "}
                    <b className={d.dd ? (d.margin >= 0 ? "good" : "bad") : ""}>{d.dd ? pc(d.margin) : `${pc(d.lo)} to ${pc(d.hi)}`}</b>
                    {d.dd ? (
                      <span className="tiny good"> {tr("✓ checked")}</span>
                    ) : (
                      <span
                        className="tiny dim"
                        title={tr("What the seller claims. The real margin is somewhere in this range: due diligence tells you where")}
                      >
                        {" "}
                        {tr("claimed by the seller · real one unknown")}
                      </span>
                    )}
                  </span>
                  <span>
                    {tr("{{heads}} people · {{products}} product{{v2}}", {
                      heads: d.heads,
                      products: d.products,
                      v2: d.products === 1 ? "" : "s",
                    })}
                  </span>
                </div>
                <div className="small">
                  {tr("Price")} <b className="num">{fmt$(d.price)}</b>{" "}
                  <span className="dim">
                    {tr("({{v0}}× revenue{{v1}})", {
                      v0: (d.price / Math.max(1, d.rev)).toFixed(1),
                      v1: d.dd && Number.isFinite(yrs) ? tr(", pays back in ≈{{v0}} years of profit", { v0: yrs.toFixed(0) }) : "",
                    })}
                  </span>
                </div>
                <div className="tiny mute">
                  {tr("With it: {{v0}} a year · world rank ≈{{v1}}", { v0: fmtRev(after), v1: fmtRank(Math.round(rankAtRev(s, after))) })}
                </div>
                <DealProductsList s={s} d={d} onOpen={(prodId) => setDealProd({ dealId: d.id, prodId })} />
                <div className="row" style={{ gap: 6 }}>
                  {!d.dd && (
                    <button
                      className="btn sm"
                      disabled={s.cash < ddCost(d)}
                      onClick={() => dispatch({ t: "dueDiligence", id: d.id })}
                      title={tr("Your accountants and lawyers go through their books: you learn the real margin before you decide")}
                    >
                      {tr("Check the books (due diligence) · {{v0}}", { v0: fmt$(ddCost(d)) })}
                    </button>
                  )}
                  <button
                    className="btn sm primary"
                    disabled={short}
                    onClick={() => dispatch({ t: "buyCompany", id: d.id, merge: true })}
                    title={d.heads > MERGE_MAX ? "" : tr("Its products become yours and its people join you, in a team of their own")}
                    style={{ display: d.heads > MERGE_MAX ? "none" : undefined }}
                  >
                    {tr("Buy and merge in · {{v0}}", { v0: fmt$(d.price) })}
                  </button>
                  <button
                    className="btn sm"
                    disabled={short}
                    onClick={() => dispatch({ t: "buyCompany", id: d.id })}
                    title={tr("It keeps running on its own: you get its profit (or loss) every month")}
                  >
                    {tr("Buy as a subsidiary")}
                  </button>
                  {short && (
                    <span className="tiny warn">
                      {tr("{{v0}} short: raise money or take a loan (Finance)", { v0: fmt$(d.price - s.cash) })}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <Subsidiaries s={s} />
      {openDeal && openProd && (
        <CardModal
          title={tr("{{company}} · {{product}}", { company: tx(openDeal.name), product: tx(openProd.name) })}
          close={() => setDealProd(null)}
          wide
        >
          <DealProductDetail s={s} d={openDeal} t={openProd} />
        </CardModal>
      )}
      <p className="tiny dim">
        {tr(
          "Worth = revenue × the software multiple of the day ({{v0}} per €1M of revenue at 20% margin, no growth). Goodwill is written off over 10 years in your P&L. Formulas: Engine → Buying companies.",
          { v0: fmtRev(worth(s, 1e6, 0, 0.2)) },
        )}
      </p>
    </div>
  );
}

/** [M118] Your subsidiaries: also under Company → Subsidiaries. */
/** [#81] people who came with a company you merged in: keep them or let them go (they keep their years of service) */
function AcquiredStaff({ s }: { s: GameState }) {
  const fresh = s.people.filter((p) => p.acquired != null && !p.acqKept && s.day - p.acquired < 365);
  if (!fresh.length) return null;
  return (
    <section className="card pad0" aria-label={tr("People who came with an acquisition")}>
      <div style={{ padding: "10px 12px" }} className="stack">
        <h3>{tr("People who came with an acquisition")}</h3>
        <span className="small mute">
          {tr(
            "They keep their years of service (a transfer of undertaking), so there's no probation: letting someone go costs severance under the law where they work.",
          )}
        </span>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>{tr("Person")}</th>
            <th className="r">{tr("Pay/mo")}</th>
            <th className="r">{tr("Morale")}</th>
            <th className="r">{tr("Severance")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {fresh.map((p) => (
            <tr key={p.id}>
              <td>
                <button className="linkbtn" onClick={() => openPerson(p.id)}>
                  <b>{tx(p.name)}</b>
                </button>
                <div className="tiny mute">{titleOf(p)}</div>
              </td>
              <td className="r num">{fmt$(p.salary)}</td>
              <td className="r num">{Math.round(p.morale)}</td>
              <td className="r num">{fmt$(severanceOf(s, p))}</td>
              <td className="row" style={{ gap: 4 }}>
                <button className="btn sm" onClick={() => dispatch({ t: "keepAcquired", id: p.id })}>
                  {tr("Keep")}
                </button>
                <button className="btn sm ghost" onClick={() => dispatch({ t: "letGo", id: p.id })}>
                  {tr("Let go · {{v0}}", { v0: fmt$(severanceOf(s, p)) })}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
/** [#81] cut a subsidiary's staff: what it costs and what it does to revenue and margin */
function TrimSub({ s, x }: { s: GameState; x: Sub }) {
  const [n, setN] = useState(Math.max(1, Math.round(x.heads * 0.1)));
  if (x.heads < 2) return null;
  const p = trimPlan(s, x, n);
  return (
    <details className="tiny">
      <summary>{tr("Cut staff")}</summary>
      <div className="row" style={{ gap: 6, flexWrap: "wrap", marginTop: 4 }}>
        <input
          type="number"
          min={1}
          max={x.heads - 1}
          value={n}
          aria-label={tr("People to let go at {{name}}", { name: x.name })}
          onChange={(e) => setN(Number(e.target.value))}
          style={{ width: 70 }}
        />
        <button className="btn sm ghost" disabled={!p.n} onClick={() => dispatch({ t: "trimSub", id: x.id, n: p.n })}>
          {tr("Let {{n}} go · {{v0}} severance", { n: p.n, v0: fmt$(p.cost) })}
        </button>
      </div>
      <span className="mute">{tr("Revenue {{rev}} a year, margin {{m}} after the cut.", { rev: fmtRev(p.rev), m: pc(p.margin) })}</span>
    </details>
  );
}
export function Subsidiaries({ s, buy }: { s: GameState; buy?: boolean }) {
  const subs = (s.subs ?? []).filter((x) => !isOutsourcingSub(x));
  const total = subs.reduce((a, x) => a + x.rev, 0),
    profit = subs.reduce((a, x) => a + x.rev * (x.margin - (s.day - x.since < 365 ? 0.06 : 0)), 0);
  return (
    <div className="stack" style={{ gap: 10 }}>
      {buy && <FootprintReview s={s} />}
      <SubsidiaryReviewCard s={s} />
      <OutsourcingSubs s={s} />
      <AcquiredStaff s={s} />
      {buy && (
        <div className="card row between">
          <span className="small">
            {subs.length ? (
              <>
                {tr("{{length}} subsidiar{{v1}} ·", { length: subs.length, v1: subs.length === 1 ? "y" : "ies" })} <b>{fmtRev(total)}</b>{" "}
                {tr("revenue a year ·")} <b className={profit >= 0 ? "good" : "bad"}>{fmt$(Math.round(profit / 12))}</b>{" "}
                {tr("profit a month")}
              </>
            ) : (
              tr("Companies you buy and keep running on their own show up here. Each can be merged in or sold at any time.")
            )}
          </span>
          <button className="btn sm" onClick={() => openDeep("world", { world: "buy" })}>
            {tr("Companies for sale")}
          </button>
        </div>
      )}
      <div className="card pad0">
        <div style={{ padding: "10px 12px" }} className="row between">
          <h3>{tr("Your companies")}</h3>
          <span className="small mute">
            {tr("Their revenue, staff and products count toward your rank and stage · merge one in or sell it whenever you like")}
          </span>
        </div>
        {!subs.length ? (
          <p className="small mute" style={{ padding: "0 12px 12px" }}>
            {tr("None yet.")}
          </p>
        ) : (
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("Company")}</th>
                <th className="r">{tr("Revenue/yr")}</th>
                <th className="r">{tr("Growth")}</th>
                <th className="r">{tr("Margin")}</th>
                <th className="r">{tr("People")}</th>
                <th className="r">{tr("Profit so far")}</th>
                <th className="r">{tr("Paid")}</th>
                <th className="r">{tr("Worth now")}</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {subs.map((x) => {
                const v = subValue(s, x),
                  young = s.day - x.since < 365;
                return (
                  <tr key={x.id}>
                    <td>
                      <b>
                        {x.cc && <Flag cc={x.cc} />} {tx(x.name)}
                      </b>
                      <div className="tiny mute">
                        {tr("{{what}} · since {{v1}}{{v2}}", {
                          what: x.what,
                          v1: shortDate(s, x.since),
                          v2: young ? tr(" · integrating (−6 pts margin)") : "",
                        })}
                      </div>
                      <TrimSub s={s} x={x} />
                    </td>
                    <td className="r num">{fmtRev(x.rev)}</td>
                    <td className={"r num " + (x.g >= 0 ? "good" : "bad")}>{pc(x.g)}</td>
                    <td className={"r num " + (x.margin - (young ? 0.06 : 0) >= 0 ? "" : "bad")}>{pc(x.margin - (young ? 0.06 : 0))}</td>
                    <td className="r num">{x.heads}</td>
                    <td className={"r num " + ((x.earned ?? 0) >= 0 ? "good" : "bad")}>{fmt$(Math.round(x.earned ?? 0))}</td>
                    <td data-sort={x.paid} className="r num">
                      {fmt$(x.paid)}
                    </td>
                    <td className={"r num " + (v >= x.paid ? "good" : "bad")}>{fmt$(Math.round(v))}</td>
                    <td className="row" style={{ gap: 4 }}>
                      {x.heads <= MERGE_MAX && (
                        <button
                          className="btn sm"
                          onClick={() => dispatch({ t: "mergeSub", id: x.id })}
                          title={tr(
                            "Its products, people and office become yours. They keep their years of service; you review who stays (they leave twice as often in the first two years)",
                          )}
                        >
                          {tr("Merge in")}
                        </button>
                      )}
                      <button
                        className="btn sm ghost"
                        onClick={() => dispatch({ t: "sellSub", id: x.id })}
                        title={tr("Buyers pay ≈90% of what it's worth")}
                      >
                        {tr("Sell · {{v0}}", { v0: fmt$(Math.round(v * 0.9)) })}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </SortableTable>
        )}
      </div>
    </div>
  );
}
