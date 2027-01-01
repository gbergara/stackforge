import { useState } from "react";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { confidence, marketReading } from "../../engine/productAdvice";
import { seatOf } from "../../engine/exec";
import { shortDate } from "../../engine";
import { openDeep } from "../kit";
const hireMarketing = (mgr = true) => {
  sessionStorage.setItem("sf.jobpos", mgr ? "marketer:4" : "marketer");
  openDeep("team", { team: "hiring" });
};
import { fmt$, fmt$2, fmtN, type GameState } from "../../engine";
import { dispatch } from "../store";
import type { Product } from "../../engine/types";
import { rivalsIn } from "../../engine/rivals";
import { roleOf } from "../../engine/data/people";
import { CATS, MODELS as MODEL_L, type CategoryId } from "../../engine/data/categories";
import { openings, outlook, product, stackAdvice, stackOpt } from "../../engine/products";
import { Chart, Pill, Tabs } from "../kit";
import { Flag, Flags } from "../face";
import { person } from "../../engine/core";
import { say } from "../../i18n/messages";
import { rivalOffices, styleLabels, styleWhat } from "../../engine/founders";
import { SuitActions, SuitReport } from "../SuitReport";

const rough = (x: number) =>
  x > 0.6
    ? tr("most of it")
    : x > 0.4
      ? tr("about half")
      : x > 0.2
        ? tr("about a quarter")
        : x > 0.08
          ? tr("a small slice")
          : tr("very little");

/** [#28] How much of the market the product's platforms reach, once people move to phones. */
function PlatformLine({ s, p }: { s: GameState; p: Product }) {
  const pr = product(s, p).devices;
  if (!pr || pr.mobile < 0.02) return null;
  const v = { v0: Math.round(pr.desktop * 100), v1: Math.round(pr.mobile * 100), name: p.name, v2: Math.round(pr.reach * 100) };
  return (
    <p className={`small ${pr.reach < 0.8 ? "warn" : "mute"}`}>
      {pr.phone < 0.5
        ? tr(
            "Devices: {{v0}}% desktop, {{v1}}% phones and tablets. {{name}} reaches {{v2}}% of the market: on phones only through the browser.",
            v,
          )
        : tr("Devices: {{v0}}% desktop, {{v1}}% phones and tablets. {{name}} reaches {{v2}}% of the market.", v)}
    </p>
  );
}

/** [#26] [#252] Lawsuits over this product: full permanent report, with open ones still answerable here. */
function Suits({ s, p }: { s: GameState; p: Product }) {
  const list = (s.suits ?? [])
    .filter((x) => (x.pid ? x.pid === p.id : x.prod === p.name))
    .sort(
      (a, b) =>
        (a.done == null ? 0 : 1) - (b.done == null ? 0 : 1) ||
        (b.done ?? b.ends ?? b.filed) - (a.done ?? a.ends ?? a.filed) ||
        b.filed - a.filed,
    );
  if (!list.length) return null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <h4>{tr("Lawsuits")}</h4>
      {list.map((x) => (
        <div key={x.id} className="stack" style={{ gap: 5, borderTop: "1px solid var(--line)", paddingTop: 6 }}>
          <SuitReport s={s} x={x} />
          <SuitActions x={x} />
        </div>
      ))}
    </div>
  );
}

/** Product → Market: competition and why users come and go. Detail depends on who you have in marketing. */
export function MarketView({ s, p }: { s: GameState; p: Product }) {
  const [tab, setTab] = useState<"rivals" | "why">("rivals");
  const { tier, who } = openings(s),
    first = who?.split(" ")[0] ?? "",
    base = product(s, p).price.base;
  const ads = (m: string) => m === "ads";
  const sh = product(s, p)
      .shares.map((x) => {
        const { name, users } = (x.mine ? s.products : s.rivals!).find((y) => y.id === x.id)!;
        return { ...x, name, users };
      })
      .sort((a, b) => b.share - a.share),
    me = sh.find((x) => x.id === p.id),
    w = p.fx.why;
  const leave = w ? w.base + w.support + w.ads + w.rating + w.rivals : 0;
  const gone = (s.rivals ?? []).filter((x) => x.cat === p.cat && x.gone != null).slice(-4);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Tabs
        tabs={[
          ["rivals", tr("Competition & lawsuits")],
          ["why", tr("Why users change")],
        ]}
        cur={tab}
        set={setTab}
      />
      <div className="grid g2" style={{ alignItems: "start" }}>
        {tab === "rivals" && (
          <div className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h3>{tr("Competition · {{l}}", { l: tr(CATS[p.cat].l) })}</h3>
              {me && (
                <Pill k={me.share > 0.4 ? "good" : me.share < 0.15 ? "bad" : ""}>
                  {tier ? tr("{{v0}}% share", { v0: Math.round(me.share * 100) }) : rough(me.share)}
                </Pill>
              )}
            </div>
            <PlatformLine s={s} p={p} />
            {!rivalsIn(s, p.cat).length ? (
              <p className="mute small">{tr("No rivals yet: the market is yours.")}</p>
            ) : (
              <SortableTable className="table">
                <thead>
                  <tr>
                    <th>{tr("Product")}</th>
                    <th className="r">{tr("Users")}</th>
                    {tier > 0 && (
                      <>
                        <th className="r">{tr("Rating")}</th>
                        <th className="r">{tr("Price")}</th>
                        <th className="r">{tr("Pull")}</th>
                      </>
                    )}
                    <th className="r">{tr("Share")}</th>
                  </tr>
                </thead>
                <tbody>
                  {sh.map((x) => {
                    const rv = (s.rivals ?? []).find((y) => y.id === x.id);
                    return (
                      <tr key={x.id} style={x.mine ? { fontWeight: 600 } : undefined}>
                        <td>
                          {tx(x.name)}
                          {x.mine ? tr(" (yours)") : ""}
                          {rv?.founder && (
                            <div className="tiny faded" title={styleWhat()[rv.founder.style]}>
                              <Flag cc={rv.founder.cc} /> {tx(rv.founder.name)} · {styleLabels()[rv.founder.style]}
                              {rivalOffices(s, rv).length > 1 && (
                                <>
                                  {" · "}
                                  {tr("offices in {{n}} countries", { n: rivalOffices(s, rv).length })}{" "}
                                  <Flags list={rivalOffices(s, rv)} max={5} />
                                </>
                              )}
                            </div>
                          )}
                        </td>
                        <td data-sort={tier || x.mine ? x.users : undefined} className="r num">
                          {tier ? fmtN(x.users) : x.mine ? fmtN(x.users) : "?"}
                        </td>
                        {tier > 0 && (
                          <>
                            <td className="r num">{(x.mine ? p.rating || 3 : rv!.rating).toFixed(1)}</td>
                            <td className="r num">
                              {x.mine
                                ? fmt$2(s.products.find((y) => y.id === x.id)!.price)
                                : ads(rv!.model) === ads(p.model)
                                  ? fmt$2(base * rv!.price)
                                  : ads(rv!.model)
                                    ? tr("free, with ads")
                                    : tr("paid")}
                            </td>
                            <td className="r num">{x.a.toFixed(1)}</td>
                          </>
                        )}
                        <td className="r num">{tier ? `${Math.round(x.share * 100)}%` : x.mine ? rough(x.share) : "?"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </SortableTable>
            )}
            {tier === 0 && (
              <div className="row small" style={{ gap: 8, alignItems: "center" }}>
                <span className="mute">
                  {tr(
                    "Hire a marketer to analyse the competition: exact shares, their ratings and prices, and why your users come and go.",
                  )}
                </span>
                <button className="btn sm" onClick={() => hireMarketing(false)}>
                  {tr("Hire a marketer")}
                </button>
              </div>
            )}
            {tier > 0 && (
              <p className="dim tiny">
                {tr(
                  "Share = each product's pull (rating, price against the market, brand and marketing) ÷ everyone's. Your share sets how much of the market you can reach.",
                )}
              </p>
            )}
            {gone.length > 0 && (
              <p className="dim tiny">
                {tr("Gone:")} {gone.map((x) => `${tx(x.name)} (${tx(x.fate)})`).join(", ")}.
              </p>
            )}
            <Suits s={s} p={p} />
          </div>
        )}
        {tab === "why" && (
          <div className="card stack" style={{ gap: 8 }}>
            <div className="cardh">
              <h3>{tr("Why users change")}</h3>
              <span className="mute small">{tr("per month{{v0}}", { v0: tier ? tr(" · {{first}}'s analysis", { first }) : "" })}</span>
            </div>
            {!w ? (
              <p className="mute small">{tr("Numbers appear once the product is out.")}</p>
            ) : tier === 0 ? (
              <p className="mute small">{tr("Hire a marketer to see where new users come from and why people leave.")}</p>
            ) : (
              <>
                <div className="row between small">
                  <span>{tr("New users")}</span>
                  <b className="num good">+{fmtN(w.gain)}</b>
                </div>
                <div className="dim tiny">
                  {tr(
                    "Market ceiling ≈ {{v0}} at your share ({{v1}}%), interest in the category {{v2}}% of normal. You have {{v3}}% of it; new users slow as it fills.",
                    {
                      v0: fmtN(w.M),
                      v1: Math.round(w.share * 100),
                      v2: Math.round(w.hype * 100),
                      v3: Math.round((p.users / Math.max(1, w.M)) * 100),
                    },
                  )}
                </div>
                {(
                  [
                    [
                      tr("Normal churn"),
                      w.base,
                      tr("{{v0}}% a month in this category, even for happy users", { v0: (CATS[p.cat].churn * 100).toFixed(0) }),
                    ],
                    [tr("Slow support"), w.support, tr("waiting customers give up")],
                    [tr("Ad load"), w.ads, tr("more ads than normal")],
                    [
                      w.rating < 0 ? tr("Great rating (keeps people)") : tr("Low rating"),
                      w.rating,
                      w.rating < 0 ? tr("above 4.0, fewer leave") : tr("below 3.0, more leave"),
                    ],
                    [tr("Switching to rivals"), w.rivals, tr("better-liked rivals pull users")],
                  ] as [string, number, string][]
                )
                  .filter(([, v]) => Math.abs(v) >= 0.5)
                  .map(([l, v, t]) => (
                    <div key={l} className="row between small" title={t}>
                      <span className="mute">
                        {l} <span className="dim tiny">· {t}</span>
                      </span>
                      <b className={"num " + (v > 0 ? "bad" : "good")}>
                        {v > 0 ? "−" : "+"}
                        {fmtN(Math.abs(v))}
                      </b>
                    </div>
                  ))}
                <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}>
                  <b>
                    {tr("Net")}{" "}
                    <span className="dim tiny" style={{ fontWeight: 400 }}>
                      {tr("per month, averaged over the last 30 days: changes show gradually")}
                    </span>
                  </b>
                  {(() => {
                    const n = Math.round(w.gain - leave);
                    return (
                      <b className={"num " + (n > 0 ? "good" : n < 0 ? "bad" : "")}>
                        {n > 0 ? "+" : n < 0 ? "−" : "±"}
                        {fmtN(Math.abs(n))}
                      </b>
                    );
                  })()}
                </div>
                {(() => {
                  const A = marketReading(s, p),
                    who = A && person(s, A.who);
                  return A && who ? (
                    <div className="stack" style={{ gap: 6 }}>
                      <b className="small">
                        {who.founder ? tr("You (CMO)") : `${who.name.split(" ")[0]} (${seatOf(who, s) ?? tr("marketing lead")})`}{" "}
                        {tr("recommends")}{" "}
                        <span className="tiny dim" style={{ fontWeight: 400 }}>
                          {tr("· {{v0}} (skill {{v1}}): a weaker lead misreads why users leave more often, and their numbers are rougher", {
                            v0: tr(confidence(A.skill)),
                            v1: Math.round(A.skill),
                          })}
                        </span>
                      </b>
                      {A.items.map((a, i) => (
                        <div key={i} className="alert tip">
                          <div style={{ width: "100%" }}>
                            <p style={{ margin: 0 }}>{say(a.text)}</p>
                            {a.plays.length > 0 && (
                              <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                                {a.plays.map((x) => {
                                  const cov = x.covered;
                                  if (cov)
                                    return (
                                      <span
                                        key={x.key}
                                        className="tiny good"
                                        title={tr("Already true in your company now, so there's nothing to click")}
                                      >
                                        ✓ {say(cov.text)}
                                        {cov.go && (
                                          <>
                                            {" "}
                                            ·{" "}
                                            <button
                                              type="button"
                                              className="alink"
                                              onClick={() => {
                                                openDeep(cov.go![0], cov.go![1]);
                                              }}
                                            >
                                              {tr("open")}
                                            </button>
                                          </>
                                        )}
                                      </span>
                                    );
                                  return x.done != null && x.again != null ? (
                                    <span
                                      key={x.key}
                                      className="tiny good"
                                      title={tr(
                                        "The marketing lead looks again on {{v0}}: if it's still a problem, the advice comes back",
                                        {
                                          v0: shortDate(s, x.again),
                                        },
                                      )}
                                    >
                                      {tr("✓ {{v0}} · done {{v1}}, re-checked {{v2}}", {
                                        v0: say(x.l),
                                        v1: shortDate(s, x.done),
                                        v2: shortDate(s, x.again),
                                      })}
                                    </span>
                                  ) : (
                                    <button
                                      key={x.key}
                                      className={"btn sm" + (x.act ? " primary" : "")}
                                      onClick={() =>
                                        x.act ? dispatch({ t: "advicePlay", key: x.key, act: x.act }) : openDeep(x.go![0], x.go![1])
                                      }
                                    >
                                      {say(x.l)}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="row small" style={{ gap: 8, alignItems: "center" }}>
                      <span className="dim tiny">
                        {tr(
                          "A Marketing Manager or CMO (or you, in the CMO seat) turns this into advice with actions: promote a marketer to manager (their card), or hire one.",
                        )}
                      </span>
                      <button className="btn sm" onClick={() => hireMarketing()}>
                        {tr("Hire a Marketing Manager")}
                      </button>
                    </div>
                  );
                })()}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** New product → Market research: where to build next, from your marketers. */
export function MarketResearch({
  s,
  cat,
  pick,
}: {
  s: GameState;
  cat: string;
  pick: (c: import("../../engine/data/categories").CategoryId, m: import("../../engine/data/categories").Model) => void;
}) {
  const { tier, who, markets: ops } = openings(s),
    first = who?.split(" ")[0] ?? "";
  if (!tier)
    return (
      <div className="card row between" style={{ gap: 8 }}>
        <span className="mute small">
          {tr(
            "Market research: a marketer compares every category (size, momentum, competition, what you could earn) before you build. A Marketing Manager or CMO recommends one.",
          )}
        </span>
        <button className="btn sm" onClick={() => hireMarketing(false)}>
          {tr("Hire a marketer")}
        </button>
      </div>
    );
  const top = ops[0],
    maxR = Math.max(1, ...ops.map((o) => o.rev));
  return (
    <div className="card stack" style={{ gap: 8 }}>
      <div className="cardh">
        <h3>{tr("Market research")}</h3>
        <span className="mute small">{tr("by {{who}}", { who: first })}</span>
      </div>
      {tier === 2 && top && (
        <div className="alert tip">
          <div>
            <b>
              {tr("{{first}} recommends: {{l}}, {{v2}}", { first, l: tr(CATS[top.cat].l), v2: tr(MODEL_L[top.model].l).toLowerCase() })}
            </b>
            <p style={{ margin: 0 }}>
              {tr(
                "About {{v0}} potential {{v1}}, {{v2}}. {{rivals}} {{v4}}{{v5}}; a good newcomer could take ≈{{v6}}%. Launch at the market price{{v7}}. Worth ≈{{v8}}/month once it's established.",
                {
                  v0: fmtN(top.size),
                  v1: CATS[top.cat].b2b ? tr("businesses") : tr("users"),
                  v2: top.momentum > 1.1 ? tr("and growing") : top.momentum < 0.9 ? tr("though interest is fading") : tr("steady"),
                  rivals: top.rivals,
                  v4: top.rivals === 1 ? tr("rival") : tr("rivals"),
                  v5: top.guessed ? tr(" (estimated)") : "",
                  v6: Math.round(top.share * 100),
                  v7: top.rivals >= 3 ? tr(", or 10% under it to win early users from crowded incumbents") : "",
                  v8: fmt$(Math.round(top.rev / 100) * 100),
                },
              )}
            </p>
          </div>
        </div>
      )}
      <Outlook s={s} cat={cat as CategoryId} />
      <SortableTable className="table small">
        <thead>
          <tr>
            <th>{tr("Category")}</th>
            <th className="r">{tr("Market")}</th>
            <th>{tr("Momentum")}</th>
            <th className="r">{tr("Rivals")}</th>
            <th className="r">{tr("Your share")}</th>
            <th className="r">{tr("Could earn")}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {ops.map((o) => (
            <tr key={o.cat} style={o.cat === cat ? { background: "var(--panel2)" } : undefined}>
              <td>
                {tr(CATS[o.cat].l)} <span className="dim tiny">{CATS[o.cat].b2b ? "B2B" : tr("consumer")}</span>
              </td>
              <td data-sort={o.size} className="r num">
                {fmtN(o.size)}
              </td>
              <td data-sort={o.momentum} className={o.momentum > 1.1 ? "good" : o.momentum < 0.9 ? "bad" : "mute"}>
                {o.momentum > 1.1 ? tr("▲ growing") : o.momentum < 0.9 ? tr("▼ fading") : tr("steady")}
              </td>
              <td className="r num">
                {o.rivals}
                {o.guessed ? "?" : ""}
              </td>
              <td className="r num">≈{Math.round(o.share * 100)}%</td>
              <td data-sort={o.rev} className="r">
                <span className="pbar" style={{ width: 60, display: "inline-block", verticalAlign: "middle" }}>
                  <i style={{ width: `${(o.rev / maxR) * 100}%`, background: "var(--good)" }} />
                </span>{" "}
                <span className="num">{fmt$(Math.round(o.rev / 100) * 100)}</span>
              </td>
              <td>
                <button className="btn sm ghost" onClick={() => pick(o.cat, o.model)}>
                  {tr("Pick")}
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </SortableTable>
      <p className="dim tiny" style={{ margin: 0 }}>
        {tr(
          'Market = people or businesses who\'d use it now; momentum = interest in two years against today. "Could earn" = a newcomer rated 3.8 at the market price, half its reachable share adopted, with the best business model ({{v0}}). "?" = rivals estimated: you\'ll see them once you launch.',
          { v0: tier === 2 ? tr("shown in the recommendation") : tr("a manager tells you which") },
        )}
      </p>
    </div>
  );
}

const LINE_C = ["var(--acc)", "var(--info)", "var(--good)", "var(--violet)", "var(--warn)"];
/** The outlook: projected market size of the selected category and the top alternatives, next six years. */
export function Outlook({ s, cat }: { s: GameState; cat: CategoryId }) {
  const ops = openings(s).markets,
    cats = [cat, ...ops.map((o) => o.cat).filter((c) => c !== cat)].slice(0, 4);
  const sel = outlook(s, cat),
    lines = cats.map((c) => outlook(s, c)),
    y0 = Math.floor(sel.pts[0].t);
  return (
    <div className="stack" style={{ gap: 6 }}>
      <b className="small">
        {tr("Outlook: market size, next 6 years")}{" "}
        <span className="dim tiny" style={{ fontWeight: 400 }}>
          {tr("({{v0}}: the shaded range is where it will likely land, 80%)", {
            v0: sel.who ? tr("{{v0}}'s forecast", { v0: sel.who.split(" ")[0] }) : tr("a rough guess"),
          })}
        </span>
      </b>
      <Chart
        h={150}
        fmt={fmtN}
        zero
        series={lines.map((o, i) => ({ v: o.pts.map((p) => p.fc), c: LINE_C[i], name: tr(CATS[cats[i]].l), dash: i > 0 }))}
        band={{ lo: sel.pts.map((p) => p.lo), hi: sel.pts.map((p) => p.hi), c: LINE_C[0] }}
        xl={(i) => (i % 2 === 0 ? String(y0 + i / 2) : "")}
      />
      <div className="row small" style={{ gap: 10, flexWrap: "wrap" }}>
        {cats.map((c, i) => (
          <span key={c}>
            <i style={{ display: "inline-block", width: 10, height: 3, background: LINE_C[i], verticalAlign: "middle", marginRight: 4 }} />
            {tr(CATS[c].l)}
            {CATS[c].from > y0 ? tr(" (from {{from}})", { from: CATS[c].from }) : ""}
          </span>
        ))}
      </div>
      <p className="dim tiny" style={{ margin: 0 }}>
        {tr(
          "Forecasts get less certain the further out they look; a more skilled marketer (marketing skill {{v0}}) narrows the range. Categories that don't exist yet appear in their year.",
          { v0: Math.round(sel.skill) },
        )}
      </p>
    </div>
  );
}

/** Stack step: what your engineers would pick for this category, and why. */
export function StackAdvice({
  s,
  cat,
  team,
  apply,
}: {
  s: GameState;
  cat: CategoryId;
  team: string;
  apply: (st: Record<string, string>) => void;
}) {
  const adv = stackAdvice(s, cat, team),
    eng = s.people
      .filter((p) => p.founder || roleOf(p.role).d === "eng")
      .sort((a, b) => (b.track === "mgr" ? 100 : 0) + b.sk[0] - ((a.track === "mgr" ? 100 : 0) + a.sk[0]))[0];
  return (
    <div className="alert tip">
      <div style={{ width: "100%" }}>
        <div className="row between">
          <b>{eng && !eng.founder ? tr("{{v0}} suggests", { v0: eng.name.split(" ")[0] }) : tr("Suggested stack")}</b>
          <button className="btn sm" onClick={() => apply(Object.fromEntries(adv.map((a) => [a.g, a.v])))}>
            {tr("Use this stack")}
          </button>
        </div>
        <div className="stack small" style={{ gap: 2, marginTop: 4 }}>
          {adv
            .filter((a) => a.v !== "none")
            .map((a) => (
              <div key={a.g}>
                <b>{tx(stackOpt(a.g, a.v)?.l)}</b> <span className="mute">· {a.why.map(say).join(", ")}</span>
              </div>
            ))}
        </div>
        <p className="dim tiny" style={{ margin: "4px 0 0" }}>
          {tr(
            "Weighs speed, reliability, performance, hiring pool and running cost, what the team already knows, and research: researched tech ships fewer bugs, bleeding-edge tech more.",
          )}
        </p>
      </div>
    </div>
  );
}
