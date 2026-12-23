import { inkOn } from "./kit";
import { tr, perLang } from "../i18n";
// [M125] Estate agents: pick an agency, give it a brief, get a shortlist.
import { useState } from "react";
import type { GameState } from "../engine";
import { fmt$ } from "../engine";
import { agenciesNow, agencyById, canSearch, AGENCIES, type AgKind, type BriefW } from "../engine/agents";
import { cityById } from "../engine/data/offices";
import { homeCity } from "../engine/homes";
import { CNAME } from "../engine/data/people";
import { dispatch } from "./store";
import { StatBars, scale, type Stat } from "./statbars";
import { PlacePicker, type Place } from "./place";

const REACH = perLang(() => ({ city: "your city only", country: "a whole country", world: tr("anywhere in the world") }) as const);
const W_L: [keyof BriefW, string][] = perLang(() => [
  ["price", tr("Price")],
  ["morale", tr("Morale boost")],
  ["cond", tr("Condition")],
  ["size", tr("Size")],
]);

/** The agency's terms as bars, scaled against the other agencies. */
function stats(a: (typeof AGENCIES)[number], kind: AgKind, all: (typeof AGENCIES)[number][]): Stat[] {
  const REF = 250000; // a typical purchase, to compare flat fees with percentages
  const buyPct = (x: typeof a) => (x.flat ? x.flat / REF : x.buyFee),
    days = (x: typeof a) => (x.days[0] + x.days[1]) / 2;
  const mx = (f: (x: typeof a) => number) => Math.max(...all.map(f)),
    mn = (f: (x: typeof a) => number) => Math.min(...all.map(f));
  const landlordPays = kind === "office" && !a.rentFee && !a.flat;
  return [
    {
      l: tr("Upfront"),
      v: scale(
        a.retainer,
        0,
        mx((x) => x.retainer),
      ),
      txt: a.retainer ? fmt$(a.retainer) : "none",
      good: false,
      tip: tr("Paid when you hire them, whatever they find"),
    },
    {
      l: tr("Buy fee"),
      v: scale(buyPct(a), 0, mx(buyPct)),
      txt: a.flat ? tr("{{v0}} flat", { v0: fmt$(a.flat) }) : `${Math.round(a.buyFee * 1000) / 10}%`,
      good: false,
      tip: tr("When you buy through them: share of the price"),
    },
    {
      l: tr("Rent fee"),
      v: scale(
        a.flat ? 0.3 : a.rentFee,
        0,
        mx((x) => x.rentFee),
      ),
      txt: a.flat ? tr("{{v0}} flat", { v0: fmt$(a.flat) }) : landlordPays ? tr("landlord pays") : `${a.rentFee} mo`,
      good: false,
      tip: tr("When you rent through them: months of rent"),
    },
    {
      l: tr("Speed"),
      v: scale(days(a), mn(days), mx(days)),
      txt: tr("{{v0}}–{{v1}} days", { v0: a.days[0], v1: a.days[1] }),
      good: false,
      tip: tr("Days until the shortlist"),
    },
    {
      l: tr("Looks at"),
      v: scale(
        a.pool,
        0,
        mx((x) => x.pool),
      ),
      txt: tr("~{{pool}} places", { pool: a.pool }),
      good: true,
      tip: tr("More places screened: a better best match"),
    },
    {
      l: tr("Judgement"),
      v: a.skill,
      txt: `${Math.round(a.skill * 100)}%`,
      good: true,
      tip: tr("How well they rank places by what you asked for"),
    },
    {
      l: tr("Haggling"),
      v: scale(
        a.neg,
        0,
        mx((x) => x.neg),
      ),
      txt: a.neg ? tr("~{{v0}}% off", { v0: Math.round(a.neg * 100) }) : "none",
      good: true,
      tip: tr("Discount they usually get off the asking price"),
    },
    {
      l: tr("Off-market"),
      v: scale(
        a.offMkt,
        0,
        mx((x) => x.offMkt),
      ),
      txt: a.offMkt ? tr("{{v0}}% of finds", { v0: Math.round(a.offMkt * 100) }) : "none",
      good: true,
      tip: tr("Places not on the portals, 6–18% under market"),
    },
    {
      l: tr("Exclusive"),
      v: scale(
        a.excl,
        0,
        mx((x) => x.excl),
      ),
      txt: a.excl ? tr("{{excl}} days", { excl: a.excl }) : "no",
      good: false,
      tip: tr("While it runs, no other agency, and you owe their fee even on a place you find yourself"),
    },
  ];
}

export function AgentDesk({ s, kind, place }: { s: GameState; kind: AgKind; place?: Place }) {
  const ags = agenciesNow(s, kind);
  const [ag, setAg] = useState(ags[0]?.id ?? ""),
    [deal, setDeal] = useState<"buy" | "rent">("rent");
  const [pl, setPl] = useState<Place>(place?.cc ? place : { cc: cityById(homeCity(s)).cc, city: homeCity(s) });
  const [max, setMax] = useState(0),
    [minSize, setMinSize] = useState(0),
    [minCond, setMinCond] = useState(0);
  const [w, setW] = useState<BriefW>({ price: 2, morale: 1, cond: 1, size: 1 });
  const a = agencyById(ag),
    open = (s.briefs ?? []).filter((b) => b.kind === kind && !b.done);
  const why = a && pl.cc ? canSearch(s, a, pl.cc, pl.city) : tr("Pick a country.");
  const money = kind === "home" ? s.savings : s.cash;
  return (
    <section className="card stack" style={{ gap: 10 }}>
      <div className="cardh">
        <h3>{tr("Estate agents")}</h3>
        <span className="mute small">{tr("tell an agency what you want; it brings you a shortlist")}</span>
      </div>
      {open.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          {open.map((b) => {
            const x = agencyById(b.ag)!;
            return (
              <div key={b.id} className="row between small lfbox">
                <span>
                  <span className="eorlogo sm" style={{ background: x.color, color: inkOn(x.color) }}>
                    {x.tag}
                  </span>{" "}
                  <b>{x.name}</b>{" "}
                  {tr("is looking {{v0}} in {{v1}}{{v2}} · shortlist in {{v3}} days", {
                    v0: b.deal === "buy" ? tr("to buy") : tr("to rent"),
                    v1: b.city ? cityById(b.city).l : (CNAME[b.cc] ?? b.cc),
                    v2: b.max ? tr(" up to {{v0}}", { v0: fmt$(b.max) }) : "",
                    v3: Math.max(0, b.due - s.day),
                  })}
                </span>
                <button className="btn sm ghost" onClick={() => dispatch({ t: "cancelBrief", id: b.id })}>
                  {tr("Cancel")}
                </button>
              </div>
            );
          })}
        </div>
      )}
      <div className="agrid">
        {AGENCIES.filter((x) => x.kinds.includes(kind)).map((x) => {
          const on = ags.includes(x);
          return (
            <button
              key={x.id}
              className={"agcard" + (ag === x.id ? " on" : "")}
              disabled={!on}
              onClick={() => setAg(x.id)}
              aria-pressed={ag === x.id}
              title={x.note}
            >
              <span className="row" style={{ gap: 8 }}>
                <span className="eorlogo" style={{ background: x.color, color: inkOn(x.color) }}>
                  {x.tag}
                </span>
                <span className="stack" style={{ gap: 0, alignItems: "flex-start" }}>
                  <b>{x.name}</b>
                  <span className="tiny mute">{on ? REACH[x.reach] : tr("opens in {{from}}", { from: x.from })}</span>
                </span>
              </span>
              <span className="tiny mute" style={{ textAlign: "left" }}>
                {x.note.split(". ")[0]}.
              </span>
              {on && (
                <StatBars
                  compact
                  stats={stats(
                    x,
                    kind,
                    AGENCIES.filter((y) => y.kinds.includes(kind)),
                  )}
                />
              )}
            </button>
          );
        })}
      </div>
      {a && (
        <div className="lfbox stack" style={{ gap: 8 }}>
          <b>{tr("Your brief for {{name}}", { name: a.name })}</b>
          <div className="row" style={{ gap: 10, flexWrap: "wrap" }}>
            <div className="seg" role="group" aria-label={tr("Buy or rent")}>
              <button aria-pressed={deal === "rent"} onClick={() => setDeal("rent")}>
                {tr("Rent")}
              </button>
              <button aria-pressed={deal === "buy"} onClick={() => setDeal("buy")}>
                {tr("Buy")}
              </button>
            </div>
            <PlacePicker value={pl} onChange={setPl} />
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            <label className="row" style={{ gap: 6 }}>
              <span className="mute">{tr("At most")}</span>
              <input
                type="number"
                step={deal === "buy" ? 10000 : 50}
                min={0}
                value={max || ""}
                placeholder="any"
                onChange={(e) => setMax(+e.target.value)}
                style={{ width: 110 }}
              />
              {deal === "rent" ? "/mo" : ""}
            </label>
            <label className="row" style={{ gap: 6 }}>
              <span className="mute">{tr("At least")}</span>
              <input
                type="number"
                min={0}
                value={minSize || ""}
                placeholder="any"
                onChange={(e) => setMinSize(+e.target.value)}
                style={{ width: 70 }}
              />
              {kind === "home" ? "m²" : "desks"}
            </label>
            <label className="row" style={{ gap: 6 }}>
              <span className="mute">{tr("Condition from")}</span>
              <input
                type="range"
                min={0}
                max={90}
                step={10}
                value={minCond}
                onChange={(e) => setMinCond(+e.target.value)}
                style={{ width: 100 }}
              />
              <b className="num">{minCond || "any"}</b>
            </label>
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            <span className="mute">{tr("What matters most")}</span>
            {W_L.map(([k, l]) => (
              <label key={k} className="row" style={{ gap: 4 }}>
                {l}
                <div className="seg" role="group" aria-label={tr("{{l}} weight", { l })}>
                  {[0, 1, 2, 3].map((v) => (
                    <button key={v} aria-pressed={w[k] === v} onClick={() => setW({ ...w, [k]: v })}>
                      {["Off", "Low", "Mid", "High"][v]}
                    </button>
                  ))}
                </div>
              </label>
            ))}
          </div>
          <div className="row" style={{ gap: 10 }}>
            <button
              className="btn primary sm"
              disabled={!!why || money < a.retainer || (kind === "office" && !s.company)}
              onClick={() =>
                dispatch({
                  t: kind === "home" ? "homeBrief" : "officeBrief",
                  ag: a.id,
                  deal,
                  cc: pl.cc!,
                  city: pl.city,
                  max: max || undefined,
                  minSize: minSize || undefined,
                  minCond: minCond || undefined,
                  w,
                })
              }
            >
              {tr("Hire {{name}}{{v1}}", { name: a.name, v1: a.retainer ? ` · ${fmt$(a.retainer)}` : "" })}
            </button>
            <span className="tiny dim">
              {why ||
                (kind === "office" && !s.company
                  ? tr("Register a company first.")
                  : money < a.retainer
                    ? tr("You need {{v0}} {{v1}}.", {
                        v0: fmt$(a.retainer),
                        v1: kind === "home" ? tr("of your own") : tr("in the business account"),
                      })
                    : tr("They screen places, drop what breaks your limits, and rank the rest by what matters to you."))}
            </span>
          </div>
        </div>
      )}
    </section>
  );
}
