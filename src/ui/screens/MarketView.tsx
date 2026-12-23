import { advise, confidence, playDone, playKey, playCovered, ADVICE_DAYS } from "../../engine/advice";
import { seatOf } from "../../engine/exec";
import { shortDate } from "../../engine";
import { openDeep } from "../kit";
const hireMarketing = (mgr = true) => { sessionStorage.setItem("sf.jobpos", mgr ? "marketer:4" : "marketer"); openDeep("team", { team: "hiring" }); };
import { fmt$, fmtN, type GameState } from "../../engine";
import { dispatch } from "../store";
import type { Product } from "../../engine/types";
import { marketTier, opportunities, outlook, rivalsIn, shares, stackAdvice } from "../../engine/rivals";
import { roleOf } from "../../engine/data/people";
import { CATS, MODELS as MODEL_L, type CategoryId } from "../../engine/data/categories";
import { refPrice } from "../../engine/products";
import { Chart, Pill } from "../kit";

const rough = (x: number) => x > 0.6 ? "most of it" : x > 0.4 ? "about half" : x > 0.2 ? "about a quarter" : x > 0.08 ? "a small slice" : "very little";

/** Product → Market: competition and why users come and go. Detail depends on who you have in marketing. */
export function MarketView({ s, p }: { s: GameState; p: Product }) {
  const { tier, who } = marketTier(s), first = who.split(" ")[0];
  const sh = shares(s, p.cat).sort((a, b) => b.share - a.share), me = sh.find((x) => x.id === p.id), w = p.fx.why;
  const leave = w ? w.base + w.support + w.ads + w.rating + w.rivals : 0;
  const gone = (s.rivals ?? []).filter((x) => x.cat === p.cat && x.gone != null).slice(-4);
  return <div className="grid g2" style={{ alignItems: "start" }}>
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh"><h3>Competition · {CATS[p.cat].l}</h3>{me && <Pill k={me.share > 0.4 ? "good" : me.share < 0.15 ? "bad" : ""}>{tier ? `${Math.round(me.share * 100)}% share` : rough(me.share)}</Pill>}</div>
      {!rivalsIn(s, p.cat).length ? <p className="mute small">No rivals yet: the market is yours.</p> :
        <table className="table"><thead><tr><th>Product</th><th className="r">Users</th>{tier > 0 && <><th className="r">Rating</th><th className="r">Price</th><th className="r">Pull</th></>}<th className="r">Share</th></tr></thead>
          <tbody>{sh.map((x) => { const rv = (s.rivals ?? []).find((y) => y.id === x.id); return <tr key={x.id} style={x.mine ? { fontWeight: 600 } : undefined}><td>{x.name}{x.mine ? " (yours)" : ""}</td>
            <td className="r num">{tier ? fmtN(x.users) : x.mine ? fmtN(x.users) : "?"}</td>
            {tier > 0 && <><td className="r num">{(x.mine ? p.rating || 3 : rv!.rating).toFixed(1)}</td><td className="r num">×{(x.mine ? p.price / refPrice(p) : rv!.price).toFixed(2)}</td><td className="r num">{x.a.toFixed(1)}</td></>}
            <td className="r num">{tier ? `${Math.round(x.share * 100)}%` : x.mine ? rough(x.share) : "?"}</td></tr>; })}</tbody></table>}
      {tier === 0 && <div className="row small" style={{ gap: 8, alignItems: "center" }}><span className="mute">Hire a marketer to analyse the competition: exact shares, their ratings and prices, and why your users come and go.</span><button className="btn sm" onClick={() => hireMarketing(false)}>Hire a marketer</button></div>}
      {tier > 0 && <p className="dim tiny">Share = each product's pull (rating, price against the market, brand and marketing) ÷ everyone's. Price ×1.00 is the market price. Your share sets how much of the market you can reach.</p>}
      {gone.length > 0 && <p className="dim tiny">Gone: {gone.map((x) => `${x.name} (${x.fate})`).join(", ")}.</p>}
    </div>
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh"><h3>Why users change</h3><span className="mute small">per month{tier ? ` · ${first}'s analysis` : ""}</span></div>
      {!w ? <p className="mute small">Numbers appear once the product is out.</p> : tier === 0 ? <p className="mute small">Hire a marketer to see where new users come from and why people leave.</p> : <>
        <div className="row between small"><span>New users</span><b className="num good">+{fmtN(w.gain)}</b></div>
        <div className="dim tiny">Market ceiling ≈ {fmtN(w.M)} at your share ({Math.round(w.share * 100)}%), interest in the category {Math.round(w.hype * 100)}% of normal. You have {Math.round((p.users / Math.max(1, w.M)) * 100)}% of it; new users slow as it fills.</div>
        {([["Normal churn", w.base, `${(CATS[p.cat].churn * 100).toFixed(0)}% a month in this category, even for happy users`], ["Slow support", w.support, "waiting customers give up"], ["Ad load", w.ads, "more ads than normal"], [w.rating < 0 ? "Great rating (keeps people)" : "Low rating", w.rating, w.rating < 0 ? "above 4.0, fewer leave" : "below 3.0, more leave"], ["Switching to rivals", w.rivals, "better-liked rivals pull users"]] as [string, number, string][])
          .filter(([, v]) => Math.abs(v) >= 0.5).map(([l, v, t]) => <div key={l} className="row between small" title={t}><span className="mute">{l} <span className="dim tiny">· {t}</span></span><b className={"num " + (v > 0 ? "bad" : "good")}>{v > 0 ? "−" : "+"}{fmtN(Math.abs(v))}</b></div>)}
        <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}><b>Net <span className="dim tiny" style={{ fontWeight: 400 }}>per month, averaged over the last 30 days: changes show gradually</span></b>{(() => { const n = Math.round(w.gain - leave); return <b className={"num " + (n > 0 ? "good" : n < 0 ? "bad" : "")}>{n > 0 ? "+" : n < 0 ? "−" : "±"}{fmtN(Math.abs(n))}</b>; })()}</div>
        {(() => { const A = advise(s, p); return A ? <div className="stack" style={{ gap: 6 }}><b className="small">{A.who.founder ? "You (CMO)" : `${A.who.name.split(" ")[0]} (${seatOf(A.who, s) ?? "marketing lead"})`} recommends <span className="tiny dim" style={{ fontWeight: 400 }}>· {confidence(A.skill)} (skill {Math.round(A.skill)}): a weaker lead misreads why users leave more often, and their numbers are rougher</span></b>
          {A.items.map((a, i) => <div key={i} className="alert tip"><div style={{ width: "100%" }}><p style={{ margin: 0 }}>{a.text}</p>{a.plays.length > 0 && <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>{a.plays.map((x) => { const d = x.act ? playDone(s, p, x) : null, cov = playCovered(s, p, x);
            if (cov) return <span key={x.l} className="tiny good" title="Already true in your company now, so there's nothing to click">✓ {cov.text}{cov.go && <> · <a href="#" onClick={(e) => { e.preventDefault(); openDeep(cov.go![0], cov.go![1] ?? {}); }}>open</a></>}</span>;
            return d != null
            ? <span key={x.l} className="tiny good" title={`The marketing lead looks again on ${shortDate(s, d + ADVICE_DAYS)}: if it's still a problem, the advice comes back`}>✓ {x.l.replace(/^Post an? /, "Posted a ")} · done {shortDate(s, d)}, re-checked {shortDate(s, d + ADVICE_DAYS)}</span>
            : <button key={x.l} className={"btn sm" + (x.act ? " primary" : "")} onClick={() => x.act ? dispatch({ t: "advicePlay", key: playKey(p, x), act: x.act }) : openDeep(x.go![0], x.go![1] ?? {})}>{x.l}</button>; })}</div>}</div></div>)}</div>
          : <div className="row small" style={{ gap: 8, alignItems: "center" }}><span className="dim tiny">A Marketing Manager or CMO (or you, in the CMO seat) turns this into advice with actions: promote a marketer to manager (their card), or hire one.</span><button className="btn sm" onClick={() => hireMarketing()}>Hire a Marketing Manager</button></div>; })()}
      </>}
    </div>
  </div>;
}

/** New product → Market research: where to build next, from your marketers. */
export function MarketResearch({ s, cat, pick }: { s: GameState; cat: string; pick: (c: import("../../engine/data/categories").CategoryId, m: import("../../engine/data/categories").Model) => void }) {
  const { tier, who } = marketTier(s), first = who.split(" ")[0];
  if (!tier) return <div className="card row between" style={{ gap: 8 }}><span className="mute small">Market research: a marketer compares every category (size, momentum, competition, what you could earn) before you build. A Marketing Manager or CMO recommends one.</span><button className="btn sm" onClick={() => hireMarketing(false)}>Hire a marketer</button></div>;
  const ops = opportunities(s), top = ops[0], maxR = Math.max(1, ...ops.map((o) => o.rev));
  return <div className="card stack" style={{ gap: 8 }}>
    <div className="cardh"><h3>Market research</h3><span className="mute small">by {first}</span></div>
    {tier === 2 && top && <div className="alert tip"><div><b>{first} recommends: {CATS[top.cat].l}, {MODEL_L[top.model].l.toLowerCase()}</b><p style={{ margin: 0 }}>
      About {fmtN(top.size)} potential {CATS[top.cat].b2b ? "businesses" : "users"}, {top.momentum > 1.1 ? "and growing" : top.momentum < 0.9 ? "though interest is fading" : "steady"}. {top.rivals} {top.rivals === 1 ? "rival" : "rivals"}{top.guessed ? " (estimated)" : ""}; a good newcomer could take ≈{Math.round(top.share * 100)}%. Launch at the market price{top.rivals >= 3 ? ", or 10% under it to win early users from crowded incumbents" : ""}. Worth ≈{fmt$(Math.round(top.rev / 100) * 100)}/month once it's established.</p></div></div>}
    <Outlook s={s} cat={cat as CategoryId} />
    <table className="table small"><thead><tr><th>Category</th><th className="r">Market</th><th>Momentum</th><th className="r">Rivals</th><th className="r">Your share</th><th className="r">Could earn</th><th /></tr></thead>
      <tbody>{ops.map((o) => <tr key={o.cat} style={o.cat === cat ? { background: "var(--panel2)" } : undefined}><td>{CATS[o.cat].l} <span className="dim tiny">{CATS[o.cat].b2b ? "B2B" : "consumer"}</span></td>
        <td className="r num">{fmtN(o.size)}</td><td className={o.momentum > 1.1 ? "good" : o.momentum < 0.9 ? "bad" : "mute"}>{o.momentum > 1.1 ? "▲ growing" : o.momentum < 0.9 ? "▼ fading" : "steady"}</td>
        <td className="r num">{o.rivals}{o.guessed ? "?" : ""}</td><td className="r num">≈{Math.round(o.share * 100)}%</td>
        <td className="r"><span className="pbar" style={{ width: 60, display: "inline-block", verticalAlign: "middle" }}><i style={{ width: `${(o.rev / maxR) * 100}%`, background: "var(--good)" }} /></span> <span className="num">{fmt$(Math.round(o.rev / 100) * 100)}</span></td>
        <td><button className="btn sm ghost" onClick={() => pick(o.cat, o.model)}>Pick</button></td></tr>)}</tbody></table>
    <p className="dim tiny" style={{ margin: 0 }}>Market = people or businesses who'd use it now; momentum = interest in two years against today. "Could earn" = a newcomer rated 3.8 at the market price, half its reachable share adopted, with the best business model ({tier === 2 ? "shown in the recommendation" : "a manager tells you which"}). "?" = rivals estimated: you'll see them once you launch.</p>
  </div>;
}

const LINE_C = ["var(--acc)", "var(--info)", "var(--good)", "var(--violet)", "var(--warn)"];
/** The outlook: projected market size of the selected category and the top alternatives, next six years. */
export function Outlook({ s, cat }: { s: GameState; cat: CategoryId }) {
  const ops = opportunities(s), cats = [cat, ...ops.map((o) => o.cat).filter((c) => c !== cat)].slice(0, 4);
  const sel = outlook(s, cat), lines = cats.map((c) => outlook(s, c)), y0 = Math.floor(sel.pts[0].t);
  return <div className="stack" style={{ gap: 6 }}>
    <b className="small">Outlook: market size, next 6 years <span className="dim tiny" style={{ fontWeight: 400 }}>({sel.who ? `${sel.who.split(" ")[0]}'s forecast` : "a rough guess"}: the shaded range is where it will likely land, 80%)</span></b>
    <Chart h={150} fmt={fmtN} zero series={lines.map((o, i) => ({ v: o.pts.map((p) => p.fc), c: LINE_C[i], name: CATS[cats[i]].l, dash: i > 0 }))}
      band={{ lo: sel.pts.map((p) => p.lo), hi: sel.pts.map((p) => p.hi), c: LINE_C[0] }} xl={(i) => (i % 2 === 0 ? String(y0 + i / 2) : "")} />
    <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>{cats.map((c, i) => <span key={c}><i style={{ display: "inline-block", width: 10, height: 3, background: LINE_C[i], verticalAlign: "middle", marginRight: 4 }} />{CATS[c].l}{CATS[c].from > y0 ? ` (from ${CATS[c].from})` : ""}</span>)}</div>
    <p className="dim tiny" style={{ margin: 0 }}>Forecasts get less certain the further out they look; a more skilled marketer (marketing skill {Math.round(sel.skill)}) narrows the range. Categories that don't exist yet appear in their year.</p>
  </div>;
}

/** Stack step: what your engineers would pick for this category, and why. */
export function StackAdvice({ s, cat, team, apply }: { s: GameState; cat: CategoryId; team: string; apply: (st: Record<string, string>) => void }) {
  const adv = stackAdvice(s, cat, team), eng = s.people.filter((p) => p.founder || roleOf(p.role).d === "eng").sort((a, b) => (b.track === "mgr" ? 100 : 0) + b.sk[0] - ((a.track === "mgr" ? 100 : 0) + a.sk[0]))[0];
  return <div className="alert tip"><div style={{ width: "100%" }}>
    <div className="row between"><b>{eng && !eng.founder ? `${eng.name.split(" ")[0]} suggests` : "Suggested stack"}</b><button className="btn sm" onClick={() => apply(Object.fromEntries(adv.map((a) => [a.g, a.v])))}>Use this stack</button></div>
    <div className="stack small" style={{ gap: 2, marginTop: 4 }}>{adv.filter((a) => a.v !== "none").map((a) => <div key={a.g}><b>{a.l}</b> <span className="mute">· {a.why.join(", ")}</span></div>)}</div>
    <p className="dim tiny" style={{ margin: "4px 0 0" }}>Weighs speed, reliability, performance, hiring pool and running cost, what the team already knows, and research: researched tech ships fewer bugs, bleeding-edge tech more.</p>
  </div></div>;
}
