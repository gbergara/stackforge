import { officeName } from "../../engine/offices";
import { SortableTable } from "../SortableTable";
import { tr, tx } from "../../i18n";
import { openPerson } from "../face";
import { AgentDesk } from "../agents";
import { OfficePic } from "../pics";
import { StatBars, scale } from "../statbars";
import { agencyById } from "../../engine/agents";
import { PlacePicker, inPlace, placeLabel, type Place } from "../place";
import { MarketViews, sortView, type MarketView } from "../marketview";
import { PropArchive, PropHistory, ValueBox } from "./PropHistory";
import { officeValue } from "../../engine/valuation";
import { useDeepTab } from "../kit";
import { movePlan } from "../../engine/relocation";
import { CNAME } from "../../engine/data/people";
import { suggestAsk } from "../../engine/hr";
import { payLevel } from "../../engine/wages";
import { useState } from "react";
import { fmt$, fmtK, shortDate, year, type GameState, type Office, type OfficeListing } from "../../engine";
import { CITIES, cityById, condOf, homeCityOf } from "../../engine/data/offices";
import { homeCity } from "../../engine/homes";
import {
  RENO,
  deskRent,
  letWaitWeeks,
  marketLetRent,
  whyCantLet,
  desksUsed,
  hq,
  occupants,
  officeCap,
  officeLoanFor,
  officeMonthly,
  officeMorale,
  renoCost,
  rentM2,
} from "../../engine/offices";
import { Av, Bar, CardModal, Pill, Tabs } from "../kit";
import { Flag } from "../face";
import { dispatch } from "../store";
import { OsmMap } from "../OsmMap";
import { OfficeAdviceCard } from "../OfficeAdvice";
import { placeAddress } from "../../engine/data/osm";
import { LivingOffices } from "../LivingOffices";

const flagOf = (city: string) => <Flag cc={cityById(city).cc} />;

export function Mine({ s, o }: { s: GameState; o: Office }) {
  const [armed, setArmed] = useState(false);
  const ppl = occupants(s, o),
    cap = officeCap(s, o),
    used = desksUsed(s, o),
    nH = ppl.filter((p) => p.mode === "hybrid").length,
    nR = ppl.filter((p) => p.mode === "remote").length,
    reno = o.renoUntil && s.day < o.renoUntil;
  const others = s.people.filter((p) => !ppl.includes(p));
  return (
    <article className="card stack" style={{ gap: 10 }}>
      <div className="row between" style={{ alignItems: "flex-start" }}>
        <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
          <OfficePic kind={o.kind} desks={o.desks} cond={o.cond} seed={o.id} size={58} />
          <div>
            <div className="eyebrow">
              {flagOf(o.city)} {tx(cityById(o.city).l)} · {o.kind === "cowork" ? tr("coworking") : o.own ? tr("owned") : tr("rented")}
              {s.hq === o.id ? tr(" · HQ") : ""}
            </div>
            <h3>
              <input
                key={o.id + ":" + (o.label ?? "")}
                type="text"
                aria-label={tr("Name of {{name}}", { name: o.name })}
                defaultValue={tx(officeName(o))}
                placeholder={tx(o.name)}
                maxLength={40}
                onBlur={(e) => {
                  if (e.target.value.trim() !== tx(officeName(o))) dispatch({ t: "nameOffice", id: o.id, name: e.target.value });
                }}
                style={{
                  font: "inherit",
                  fontWeight: 700,
                  borderColor: "transparent",
                  background: "none",
                  padding: 0,
                  width: "100%",
                  maxWidth: 320,
                }}
              />
            </h3>
            {o.label && <div className="tiny mute">{tx(o.name)}</div>}
          </div>
        </div>
        <div className="stack" style={{ gap: 2, alignItems: "flex-end" }}>
          <b className="num">{tr("{{v0}}/mo", { v0: fmt$(officeMonthly(s, o) - (o.sublet?.rent ?? 0)) })}</b>
          <span className="dim tiny">
            {tr("total")}
            {ppl.length ? tr(" · {{v0}} per person", { v0: fmt$((officeMonthly(s, o) - (o.sublet?.rent ?? 0)) / ppl.length) }) : ""}
          </span>
        </div>
      </div>
      <OsmMap city={o.city} seed={`${o.kind}:${o.m2}:${o.name}`} kind="office" osmId={o.osmId} />
      <div className="row" style={{ gap: 6 }}>
        <Pill k={o.cond >= 80 ? "good" : o.cond < 55 ? "warn" : ""}>
          {tr(condOf(o.cond).l)} · {Math.round(o.cond)}
        </Pill>
        <Pill k={used > cap ? "bad" : ""}>
          {tr("{{v0}} of {{cap}} desks used{{v2}}{{v3}}", {
            v0: +used.toFixed(1),
            cap,
            v2: nH ? tr(" ({{nH}} hybrid at ½ desk)", { nH }) : "",
            v3: cap - used >= 1 ? tr(" · {{v0}} free", { v0: Math.floor(cap - used) }) : "",
          })}
        </Pill>
        <span
          className="dim tiny"
          title={tr("{{desks}} desks in total{{v1}}{{v2}}", {
            desks: o.desks,
            v1: o.sublet
              ? tr("; {{desks}} sublet to {{who}}, so {{cap}} are yours", { desks: o.sublet.desks, who: o.sublet.who, cap })
              : "",
            v2: o.renoUntil && s.day < o.renoUntil ? tr("; half closed while builders are in") : "",
          })}
        >
          {tr(ppl.length === 1 ? "{{n}} person" : "{{n}} people", { n: ppl.length })}
          {nH ? tr(" · {{nH}} hybrid (half a desk each)", { nH }) : ""}
          {nR ? tr(" · {{nR}} remote (no desk)", { nR }) : ""}
          {o.sublet ? tr(" · {{desks}} desks, {{v1}} sublet", { desks: o.desks, v1: o.sublet.desks }) : ""}
          {o.renoUntil && s.day < o.renoUntil ? tr(" · half closed for works") : ""}
        </span>
        <Pill k="info">
          {tr("morale")} {officeMorale(s, ppl[0]?.id ?? "") >= 0 ? "+" : ""}
          {o.kind === "cowork" ? 2 : 4}
          {o.cond >= 60 ? "+" : ""}
          {Math.round((o.cond - 60) / 10)}
        </Pill>
        {reno && <Pill k="warn">{tr("Builders in until {{v0}}", { v0: shortDate(s, o.renoUntil!) })}</Pill>}
        {o.own && <Pill k="good">{tr("Worth {{v0}}", { v0: fmtK(o.value) })}</Pill>}
      </div>
      <Bar v={Math.min(100, (100 * used) / Math.max(1, cap))} c={used > cap ? "var(--bad)" : used >= cap ? "var(--warn)" : "var(--cyan)"} />
      {used > cap + 1e-9 && (
        <div className="alert warn">
          <div>
            <b>
              {tr("{{v0}} {{v1}} no desk", {
                v0: Math.ceil(used - cap),
                v1: Math.ceil(used - cap) === 1 ? tr("person has") : tr("people have"),
              })}
            </b>
            <p>
              {tr("{{v0}}Rent more desks, move someone to another office, or make someone hybrid or remote (their card → Manage).", {
                v0: reno ? tr("Builders take half the space until the renovation ends. ") : "",
              })}
            </p>
          </div>
        </div>
      )}
      {!ppl.length ? (
        <span className="mute small">{tr("Nobody works here yet.")}</span>
      ) : (
        <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
          {[...ppl]
            .sort((a, b) => MODE_ORD[a.mode ?? "onsite"] - MODE_ORD[b.mode ?? "onsite"])
            .map((p) => {
              const m = p.mode ?? "onsite";
              return (
                <button
                  key={p.id}
                  className="chip row"
                  style={{
                    gap: 6,
                    alignItems: "center",
                    padding: "2px 8px 2px 2px",
                    borderRadius: 999,
                    border: "1px solid var(--line)",
                    background: "transparent",
                    color: "inherit",
                    cursor: "pointer",
                  }}
                  onClick={() => openPerson(p.id)}
                  title={tr("{{name}}: {{v1}}. Click to open their card.", {
                    name: p.name,
                    v1:
                      m === "onsite"
                        ? tr("on-site, a full desk")
                        : m === "hybrid"
                          ? tr("hybrid, half a desk (shares it)")
                          : tr("remote, no desk"),
                  })}
                >
                  <Av p={p} plain />
                  <span className="small">{p.founder ? tr("You") : p.name.split(" ")[0]}</span>
                  {m !== "onsite" && <Pill k={m === "hybrid" ? "info" : ""}>{m === "hybrid" ? tr("Hybrid · ½ desk") : tr("Remote")}</Pill>}
                </button>
              );
            })}
        </div>
      )}
      <div className="gitem" style={{ display: "grid", gap: 3 }}>
        {o.kind === "cowork" ? (
          <div className="row between small">
            <span className="mute">{tr("Desks: {{desks}} × {{v1}}", { desks: o.desks, v1: fmt$(o.rent) })}</span>
            <span className="num">{fmt$(o.desks * o.rent)}</span>
          </div>
        ) : o.own ? (
          <>
            {o.loan && (
              <div className="row between small">
                <span className="mute">{tr("Mortgage")}</span>
                <span className="num">{fmt$(o.loan.pay)}</span>
              </div>
            )}
            <div className="row between small">
              <span className="mute">{tr("Property tax and upkeep")}</span>
              <span className="num">{fmt$(Math.round((o.value * 0.006) / 12))}</span>
            </div>
          </>
        ) : (
          <div className="row between small">
            <span className="mute">
              {tr("Rent: {{m2}} m², {{desks}} desks{{v2}}", {
                m2: o.m2,
                desks: o.desks,
                v2: o.desks ? tr(" ({{v0}} a desk)", { v0: fmt$(o.rent / o.desks) }) : "",
              })}
            </span>
            <span className="num">{fmt$(o.rent)}</span>
          </div>
        )}
        {o.sublet && (
          <div className="row between small">
            <span className="mute">{tr("Sublet to {{who}} ({{desks}} desks)", { who: o.sublet.who, desks: o.sublet.desks })}</span>
            <span className="num good">−{fmt$(o.sublet.rent)}</span>
          </div>
        )}
        <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 4 }}>
          <b>{tr("Every month")}</b>
          <b className="num">{fmt$(officeMonthly(s, o) - (o.sublet?.rent ?? 0))}</b>
        </div>
      </div>
      {o.loan && <OfficeLoan s={s} o={o} />}
      <MoveAll s={s} o={o} />
      {o.kind === "office" && <LetOut s={s} o={o} />}
      {o.own && <ValueBox val={officeValue(s, o)} />}
      <PropHistory s={s} id={"o:" + o.id} />
      {o.sublet && !o.sublet.whole && (
        <div className="alert tip">
          <div>
            <b>{tr("Sublet to {{who}}", { who: o.sublet.who })}</b>
            {o.sublet.kind ? <span className="dim"> · {o.sublet.kind}</span> : null}
            <p>
              {tr("{{v0}}{{desks}} desks, +{{v2}}/month {{v3}}", {
                v0:
                  o.sublet.since != null
                    ? tr("Since {{v0}} {{v1}} · ", { v0: shortDate(s, o.sublet.since), v1: year(s, o.sublet.since) })
                    : "",
                desks: o.sublet.desks,
                v2: fmt$(o.sublet.rent),
                v3: o.sublet.flex
                  ? tr("month to month: they leave when a long-term tenant signs for the whole office.")
                  : tr("until {{v0}} {{v1}}.", { v0: shortDate(s, o.sublet.until), v1: year(s, o.sublet.until) }),
              })}
            </p>
          </div>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "endSublet", id: o.id })}>
            {tr("End")}
          </button>
        </div>
      )}
      <div className="row" style={{ gap: 6 }}>
        {o.kind === "cowork" && (
          <>
            <button
              className="btn sm"
              onClick={() => dispatch({ t: "setDesks", id: o.id, n: o.desks - 1 })}
              disabled={o.desks <= Math.max(1, Math.ceil(used))}
            >
              {tr("− desk")}
            </button>
            <button
              className="btn sm"
              onClick={() => dispatch({ t: "setDesks", id: o.id, n: o.desks + 1 })}
              disabled={o.desks >= (o.maxDesks ?? 12)}
              title={tr("{{v0}} desks: {{v1}} a month", { v0: o.desks + 1, v1: fmt$((o.desks + 1) * o.rent) })}
            >
              {tr("+ desk · {{v0}} → {{v1}}/mo", { v0: fmt$(o.rent), v1: fmt$((o.desks + 1) * o.rent) })}
            </button>
          </>
        )}
        {o.kind === "office" &&
          (Object.keys(RENO) as (keyof typeof RENO)[]).map((k) => (
            <button
              key={k}
              className="btn sm"
              disabled={!!reno || o.cond >= RENO[k].to || s.cash < renoCost(s, o, k) || (!o.own && k === "full")}
              title={tr("{{l}}. {{days}} days with half the desks.{{v2}}", {
                l: RENO[k].l,
                days: RENO[k].days,
                v2: !o.own && k === "full" ? tr(" Needs the landlord: only for owned offices.") : "",
              })}
              onClick={() => dispatch({ t: "renovate", id: o.id, k })}
            >
              {k === "light" ? tr("Refresh") : tr("Renovate")} · {fmtK(renoCost(s, o, k))}
            </button>
          ))}
        {s.hq !== o.id && (
          <button className="btn sm" onClick={() => dispatch({ t: "makeHQ", id: o.id })}>
            {tr("Make HQ")}
          </button>
        )}
        {others.length > 0 && used < cap && (
          <select
            aria-label={tr("Move someone to {{name}}", { name: officeName(o) })}
            value=""
            onChange={(e) => e.target.value && dispatch({ t: "assignOffice", person: e.target.value, office: o.id })}
            style={{ width: "auto" }}
          >
            <option value="">{tr("Move someone here…")}</option>
            {others.map((p) => {
              const away = p.founder && o.city !== homeCity(s);
              return (
                <option key={p.id} value={p.id} disabled={away}>
                  {p.founder
                    ? away
                      ? tr("You: you live in {{l}}; get a home in {{v1}} first (Personal → Home)", {
                          l: cityById(homeCity(s)).l,
                          v1: cityById(o.city).l,
                        })
                      : tr("You")
                    : p.name}
                </option>
              );
            })}
          </select>
        )}
        <button
          className={"btn sm" + (armed ? " primary" : " ghost")}
          onClick={() => {
            if (armed) {
              dispatch({ t: "leaveOffice", id: o.id });
              setArmed(false);
            } else setArmed(true);
          }}
        >
          {armed
            ? o.own
              ? tr("Sell · {{v0}} net", { v0: fmtK(o.value * 0.95 - (o.loan?.bal ?? 0)) })
              : tr("Confirm{{v0}}", { v0: o.deposit ? tr(" · {{v0}} back", { v0: fmt$(o.deposit) }) : "" })
            : o.own
              ? tr("Sell")
              : tr("Leave")}
        </button>
      </div>
    </article>
  );
}

function Listing({ s, l, down, years }: { s: GameState; l: OfficeListing; down: number; years: number }) {
  const c = cityById(l.city),
    m = l.kind === "office" ? officeLoanFor(s, l, down / 100, years) : null;
  const monthly = l.kind === "cowork" ? l.rent : l.rent;
  return (
    <article className="gitem" style={{ display: "grid", gap: 6 }}>
      <OfficePic kind={l.kind} desks={l.desks} cond={l.cond} seed={l.id} size={58} />
      <div className="row between">
        <span className="brand2">
          {flagOf(l.city)} {tx(c.l)} · {l.kind === "cowork" ? tr("coworking") : tr("office")}
        </span>
        <span className="dim tiny">{tr("{{v0}}d left", { v0: l.expires - s.day })}</span>
      </div>
      <b>{tx(l.name)}</b>
      <OsmMap city={l.city} seed={`${l.kind}:${l.m2}:${l.name}`} area={l.area} kind="office" osmId={l.osmId} />
      {l.url && (
        <>
          {" "}
          <a className="tiny" href={l.url} target="_blank" rel="noopener noreferrer">
            {tr("real space: website ↗")}
          </a>
        </>
      )}
      {l.via && (
        <div className="small">
          <Pill k="info">{tr("Found for you by {{name}}", { name: agencyById(l.via, cityById(l.city).cc, year(s))?.name })}</Pill>
        </div>
      )}
      {l.hot && !l.deal && (
        <div className="alert warn" style={{ padding: "6px 10px" }}>
          <div className="small">
            <b>{tr("🔥 Hot deal · {{v0}}% under market", { v0: Math.round(l.hot * 100) })}</b>
            <p className="tiny">
              {tr("A motivated seller{{v0}}. Gone in {{v1}} days.", {
                v0: l.kind === "cowork" ? tr(": cheap desks") : "",
                v1: Math.max(1, l.expires - s.day),
              })}
            </p>
          </div>
        </div>
      )}
      {l.deal && (
        <div className="alert tip" style={{ padding: "6px 10px" }}>
          <div className="small">
            <b>{tr("Deal · ≈{{v0}}% under market", { v0: Math.round(l.deal.est * 100) })}</b>
            <p className="tiny">
              {tr(
                "{{who}}'s estimate, from an estate or forced sale. Let out ≈{{v1}}% gross a year. Estimates can be wrong: a weaker accountant misjudges more.",
                { who: l.deal.who, v1: (l.deal.yield * 100).toFixed(1) },
              )}
            </p>
          </div>
        </div>
      )}
      {(() => {
        const mkt = l.kind === "cowork" ? deskRent(s, l.city) : l.m2 * rentM2(s, l.city),
          r = l.rent / Math.max(1, mkt),
          mor = (l.kind === "office" ? 4 : 2) + (l.cond - 60) / 10;
        return (
          <StatBars
            compact
            stats={[
              {
                l: tr("Rent"),
                v: scale(r, 0.6, 1.4),
                txt: (() => {
                  const k = Math.round((r - 1) * 100);
                  return tr("{{p}} vs city", { p: k === 0 ? "±0%" : `${k < 0 ? "−" : "+"}${Math.abs(k)}%` });
                })(),
                good: false,
                tip:
                  l.kind === "cowork"
                    ? tr("Against a typical desk in {{city}} today", { city: c.l })
                    : tr("Against a typical office of this size in {{city}} today", { city: c.l }),
              },
              { l: tr("Condition"), v: l.cond / 100, txt: tx(condOf(l.cond).l), good: true },
              {
                l: tr("Morale"),
                v: scale(mor, -2, 8),
                txt: `${mor >= 0 ? "+" : ""}${mor.toFixed(0)}`,
                good: true,
                tip: tr("What working here does to people's morale (own office +4, coworking +2, ±1 per 10 points of condition)"),
              },
              {
                l: tr("Desks"),
                v: scale(l.desks, 0, 60),
                txt: l.kind === "cowork" ? `up to ${l.desks}` : `${l.desks} · ${l.m2} m²`,
                good: true,
              },
            ]}
          />
        );
      })()}
      <div className="row between small">
        <span>
          {tr("Rent")} <b className="num">{fmt$(monthly)}</b>
          {l.kind === "cowork" ? tr("/desk per month") : tr("/mo")}
        </span>
        {l.kind === "office" && (
          <span>
            {tr("Buy")} <b className="num">{fmtK(l.price)}</b>
          </span>
        )}
      </div>
      {c.id !== homeCityOf(s) && (
        <span className="dim tiny">
          {tr("Salaries here ≈ {{v0}}% of {{city}}'s today. Hiring for this office brings mostly local candidates.", {
            v0: Math.round((payLevel(s, { city: c.id }) / payLevel(s, { city: homeCityOf(s) })) * 100),
            city: tr(cityById(homeCityOf(s)).l),
          })}
        </span>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button
          className="btn sm"
          disabled={!s.bank || s.cash < (l.kind === "cowork" ? l.rent * 2 : l.rent * 3)}
          onClick={() =>
            dispatch({
              t: "leaseOffice",
              id: l.id,
              desks: l.kind === "cowork" ? Math.min(l.desks, Math.max(2, s.people.length + 1)) : undefined,
            })
          }
        >
          {tr("Rent{{v0}}", { v0: l.kind === "office" ? tr(" · {{v0}} to start", { v0: fmtK(l.rent * 3) }) : "" })}
        </button>
        {m && (
          <button
            className="btn sm primary"
            disabled={(m.loan > 0 && !m.ok) || s.cash < m.upfront || !s.company || s.company.form === "sole"}
            title={
              m.why ||
              tr("{{down}}% down + ≈10% taxes: {{v1}}{{v2}}", {
                down,
                v1: fmt$(m.upfront),
                v2: m.loan ? tr("; then {{v0}}/mo for {{years}} years", { v0: fmt$(m.pay), years }) : "",
              })
            }
            onClick={() => dispatch({ t: "buyOffice", id: l.id, down: down / 100, years })}
          >
            {tr("Buy · {{v0}} upfront{{v1}}", { v0: fmtK(m.upfront), v1: m.loan ? tr(" + {{v0}}/mo", { v0: fmt$(m.pay) }) : "" })}
          </button>
        )}
      </div>
    </article>
  );
}

const MODE_ORD: Record<string, number> = { onsite: 0, hybrid: 1, remote: 2 };
export function Offices({ s }: { s: GameState }) {
  const [tab, setTab] = useDeepTab<"mine" | "living" | "market" | "prices">("offices", s.offices.length ? "mine" : "market");
  // The Offices deep link starts in the compact list; cards are an explicit choice.
  const [view, setView] = useState<"list" | "cards">("list");
  const [pl, setPl] = useState<Place>({}),
    [kind, setKind] = useState<"all" | "office" | "cowork">("all"),
    [down, setDown] = useState(40),
    [years, setYears] = useState(15),
    [mv, setMv] = useState<MarketView>("all");
  const city = pl.city ?? "all",
    cc = pl.cc ?? "all";
  const inKind = s.officeMarket.filter((l) => kind === "all" || l.kind === kind);
  const value = (l: (typeof inKind)[number]) =>
    l.kind === "cowork" ? l.rent / Math.max(1, deskRent(s, l.city) * l.desks) : l.rent / Math.max(1, l.m2 * rentM2(s, l.city)); // < 1: under the city's going rate
  const list = sortView(
    inKind.filter((l) => inPlace(pl, l.city)),
    mv,
    {
      hot: (l) => (l.hot ?? 0) + (l.deal ? l.deal.est : 0),
      value,
      price: (l) => l.rent,
      size: (l) => l.m2,
      since: (l) => l.since ?? 0,
      ends: (l) => l.expires,
    },
  );
  const count = (p: Place) => inKind.filter((l) => inPlace(p, l.city)).length;
  const hotN = inKind.filter((l) => inPlace(pl, l.city) && (l.hot || l.deal)).length;
  const h = hq(s);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <Tabs
        tabs={[
          ["mine", tr("Your offices ({{length}})", { length: s.offices.length })],
          ["living", tr("Living offices")],
          ["market", tr("Listings ({{length}})", { length: s.officeMarket.length })],
          ["prices", tr("Cities & prices")],
        ]}
        cur={tab}
        set={setTab}
      />
      <OfficeAdviceCard s={s} onListings={() => setTab("market")} />
      {tab === "mine" &&
        s.offices.length > 0 &&
        (() => {
          const tot = s.offices.reduce((a, o) => a + officeMonthly(s, o) - (o.sublet?.rent ?? 0), 0),
            desks = s.offices.reduce((a, o) => a + officeCap(s, o), 0);
          return (
            <div className="row small" style={{ gap: 16 }}>
              <span>
                <span className="mute">{tr("All offices")}</span>{" "}
                {tot >= 0 ? (
                  <b className="num">{tr("{{cost}}/month", { cost: fmt$(tot) })}</b>
                ) : (
                  <b className="num good">{tr("+{{v0}}/month net income", { v0: fmt$(-tot) })}</b>
                )}
              </span>
              <span className="mute">
                {tr("{{desks}} desks · {{length}} {{v2}}{{v3}}", {
                  desks,
                  length: s.people.length,
                  v2: s.people.length === 1 ? tr("person") : tr("people"),
                  v3: tot > 0 ? tr(" · {{v0}} a person", { v0: fmt$(tot / Math.max(1, s.people.length)) }) : "",
                })}
              </span>
            </div>
          );
        })()}
      {tab === "mine" && s.offices.length > 0 && (
        <div className="row between">
          <span className="dim small">{tr("Click an office to open its card.")}</span>
          <div className="seg" role="group" aria-label={tr("View")}>
            <button aria-pressed={view === "list"} onClick={() => setView("list")}>
              {tr("List")}
            </button>
            <button aria-pressed={view === "cards"} onClick={() => setView("cards")}>
              {tr("Cards")}
            </button>
          </div>
        </div>
      )}
      {tab === "mine" &&
        (s.offices.length ? (
          view === "list" ? (
            <OfficeList s={s} />
          ) : (
            <div className="grid g2" style={{ alignItems: "start" }}>
              {s.offices.map((o) => (
                <Mine key={o.id} s={s} o={o} />
              ))}
            </div>
          )
        ) : (
          <div className="empty">
            <b>{tr("You work from home")}</b>
            {tr("Rent coworking desks or an office to make room for a team. New listings arrive every week.")}
            <div style={{ marginTop: 10 }}>
              <button className="btn primary" onClick={() => setTab("market")}>
                {tr("See listings")}
              </button>
            </div>
          </div>
        ))}
      {tab === "mine" && <PropArchive s={s} kinds={["office", "cowork"]} />}
      {tab === "living" && <LivingOffices s={s} />}
      {tab === "market" && (
        <>
          <div className="row" style={{ gap: 10 }}>
            <PlacePicker value={pl} onChange={setPl} count={count} />
            <div className="seg" role="group" aria-label={tr("Type")}>
              {(
                [
                  ["all", tr("All")],
                  ["office", tr("Offices")],
                  ["cowork", tr("Coworking")],
                ] as const
              ).map(([k, l]) => (
                <button key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>
                  {l}
                </button>
              ))}
            </div>
            <label className="row small" style={{ gap: 6 }}>
              <span className="mute">{tr("Buying: down")}</span>
              <input
                type="range"
                min={40}
                max={100}
                step={10}
                value={down}
                onChange={(e) => setDown(+e.target.value)}
                style={{ width: 110 }}
              />
              <b className="num">{down}%</b>
            </label>
            <div className="seg" role="group" aria-label={tr("Loan term")} style={down >= 100 ? { opacity: 0.4 } : undefined}>
              {[5, 10, 15, 20].map((y) => (
                <button key={y} aria-pressed={years === y} onClick={() => setYears(y)}>
                  {y}y
                </button>
              ))}
            </div>
            <span className="dim tiny">
              {tr("{{v0}} · banks lend up to 60% for commercial property", {
                v0: h ? tr("HQ: {{name}}", { name: officeName(h) }) : tr("No office yet"),
              })}
            </span>
          </div>
          <MarketViews cur={mv} set={setMv} hot={hotN} />
          {cc !== "all" && (
            <div className="row small" style={{ gap: 8 }}>
              <button
                className="btn sm"
                onClick={() =>
                  dispatch({ t: "browseListings", cc, city: city !== "all" ? city : undefined, kind: kind !== "all" ? kind : undefined })
                }
              >
                {tr("Search the listings in {{v0}} (free)", { v0: placeLabel(pl) })}
              </button>
              <span className="dim tiny">{tr("Or hire an estate agent below to search to your brief.")}</span>
            </div>
          )}
          {list.length ? (
            <div className="gear">
              {list.map((l) => (
                <Listing key={l.id} s={s} l={l} down={down} years={years} />
              ))}
            </div>
          ) : (
            <div className="empty">
              <b>{tr("Nothing on the market here right now")}</b>
              {cc !== "all"
                ? tr("Search the listings here, ask an agent, or wait: new listings arrive every week.")
                : tr("Pick a country to search its listings, or wait: new listings arrive every week.")}
            </div>
          )}
          <AgentDesk s={s} kind="office" place={cc !== "all" ? pl : undefined} />
        </>
      )}
      {tab === "prices" && (
        <div className="card pad0 scroll">
          <SortableTable className="table">
            <thead>
              <tr>
                <th>{tr("City")}</th>
                <th className="r">{tr("Office rent €/m²/mo")}</th>
                <th className="r">{tr("Buy €/m²")}</th>
                <th className="r">{tr("Coworking desk")}</th>
                <th className="r">{tr("Salaries vs Spain")}</th>
              </tr>
            </thead>
            <tbody>
              {CITIES.map((c) => (
                <tr key={c.id}>
                  <td data-sort={c.l}>
                    {flagOf(c.id)} {tx(c.l)}
                  </td>
                  <td className="r num">{rentM2(s, c.id).toFixed(1)}</td>
                  <td className="r num">{fmt$(Math.round(c.price * (rentM2(s, c.id) / c.rent)))}</td>
                  <td className="r num">{fmt$(deskRent(s, c.id))}</td>
                  <td className="r num">{Math.round(c.pay * 100)}%</td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
          <p className="dim tiny" style={{ padding: "8px 12px" }}>
            {tr(
              "Typical B-grade office space, scaled through the years by each market's cycle (Spain's 2007 peak and crash, Berlin and Lisbon's later boom).",
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/** An office mortgage, with early payments from the business account (same rules as a home). */
function OfficeLoan({ s, o }: { s: GameState; o: Office }) {
  const L = o.loan!,
    [amt, setAmt] = useState("10000"),
    [mode, setMode] = useState<"pay" | "term">("term");
  const end = s.day + L.left * 30,
    part = Math.min(+amt || 0, L.bal);
  return (
    <div className="gitem" style={{ display: "grid", gap: 6 }}>
      <div className="row between small">
        <b>{tr("Mortgage")}</b>
        <span className="num">{tr("{{v0}}/month · {{v1}}%", { v0: fmt$(L.pay), v1: (L.rate * 100).toFixed(1) })}</span>
      </div>
      <div className="bar">
        <i style={{ width: `${(1 - L.left / L.months) * 100}%`, background: "var(--good)" }} />
      </div>
      <div className="row between small">
        <span className="mute">
          {tr("{{v0}} still owed · {{left}} of {{months}} payments left", { v0: fmt$(L.bal), left: L.left, months: L.months })}
        </span>
        <span>{tr("ends {{d}}", { d: `${shortDate(s, end)} ${year(s, end)}` })}</span>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <input
          type="number"
          min={0}
          step={1000}
          value={amt}
          onChange={(e) => setAmt(e.target.value)}
          aria-label={tr("Amount to pay off")}
          style={{ width: 110 }}
        />
        <div className="seg" role="group" aria-label={tr("What to reduce")}>
          <button aria-pressed={mode === "pay"} onClick={() => setMode("pay")}>
            {tr("Lower payment")}
          </button>
          <button aria-pressed={mode === "term"} onClick={() => setMode("term")}>
            {tr("Shorter term")}
          </button>
        </div>
        <button
          className="btn sm"
          disabled={!(part > 0) || s.cash < part * 1.0025}
          onClick={() => dispatch({ t: "payOfficeLoan", office: o.id, amt: part, mode })}
        >
          {tr("Pay {{v0}}", { v0: fmtK(part) })}
        </button>
        <button
          className="btn sm primary"
          disabled={s.cash < L.bal * 1.0025}
          onClick={() => dispatch({ t: "payOfficeLoan", office: o.id })}
        >
          {tr("Pay it all · {{v0}}", { v0: fmtK(L.bal * 1.0025) })}
        </button>
      </div>
      <span className="dim tiny">
        {tr(
          "From the business account ({{v0}}). Early repayment fee 0.25%. Lower payment keeps the end date; shorter term keeps the payment and saves more interest.",
          { v0: fmt$(s.cash) },
        )}
      </span>
    </div>
  );
}

/** [M90] Rent out an office you own, whole. */
function LetOut({ s, o }: { s: GameState; o: Office }) {
  const mk = marketLetRent(s, o),
    [ask, setAsk] = useState(0),
    [open, setOpen] = useState(false),
    why = whyCantLet(s, o),
    sub = !o.own;
  if (o.sublet?.whole)
    return (
      <div className="alert tip">
        <div>
          <b>{sub ? tr("Sublet to {{who}}", { who: o.sublet.who }) : tr("Let to {{who}}", { who: o.sublet.who })}</b>
          {o.sublet.kind ? <span className="dim"> · {o.sublet.kind}</span> : null}
          <p>
            {sub
              ? tr("{{v0}}+{{v1}}/month until {{v2}} {{v3}} (market today ≈ {{v4}}). You still pay your rent of {{v5}} a month.", {
                  v0:
                    o.sublet.since != null
                      ? tr("Subtenant since {{v0}} {{v1}} · ", { v0: shortDate(s, o.sublet.since), v1: year(s, o.sublet.since) })
                      : "",
                  v1: fmt$(o.sublet.rent),
                  v2: shortDate(s, o.sublet.until),
                  v3: year(s, o.sublet.until),
                  v4: fmt$(mk),
                  v5: fmt$(o.rent),
                })
              : tr(
                  "{{v0}}+{{v1}}/month until {{v2}} {{v3}} (market today ≈ {{v4}}). You still pay the mortgage, property tax and upkeep.",
                  {
                    v0:
                      o.sublet.since != null
                        ? tr("Tenant since {{v0}} {{v1}} · ", { v0: shortDate(s, o.sublet.since), v1: year(s, o.sublet.since) })
                        : "",
                    v1: fmt$(o.sublet.rent),
                    v2: shortDate(s, o.sublet.until),
                    v3: year(s, o.sublet.until),
                    v4: fmt$(mk),
                  },
                )}
          </p>
        </div>
        <button
          className="btn sm ghost"
          title={tr("Commercial leases can't be ended for free")}
          onClick={() => dispatch({ t: "endSublet", id: o.id })}
        >
          {sub
            ? tr("Break the sublease early · {{v0}}", { v0: fmt$(o.sublet.rent * 3) })
            : tr("End the lease early · {{v0}}", { v0: fmt$(o.sublet.rent * 3) })}
        </button>
      </div>
    );
  if (o.letting)
    return (
      <div className="alert tip">
        <div>
          <b>
            {sub
              ? tr("For sublease at {{v0}}/month", { v0: fmt$(o.letting.ask) })
              : tr("For rent at {{v0}}/month", { v0: fmt$(o.letting.ask) })}
          </b>
          <p>
            {sub
              ? tr(
                  "Listed {{v0}} weeks ago · market ≈ {{v1}} · typically {{v2}} weeks to find a subtenant at this price. Offers arrive in the inbox.",
                  { v0: Math.round((s.day - o.letting.since) / 7), v1: fmt$(mk), v2: Math.round(letWaitWeeks(s, o, o.letting.ask)) },
                )
              : tr(
                  "Listed {{v0}} weeks ago · market ≈ {{v1}} · typically {{v2}} weeks to find a tenant at this price. Offers arrive in the inbox.",
                  { v0: Math.round((s.day - o.letting.since) / 7), v1: fmt$(mk), v2: Math.round(letWaitWeeks(s, o, o.letting.ask)) },
                )}
          </p>
        </div>
        <div className="row" style={{ gap: 4 }}>
          <button
            className="btn sm"
            onClick={() => dispatch({ t: "listForRent", id: o.id, ask: Math.round((o.letting!.ask * 0.92) / 50) * 50 })}
          >
            {tr("Lower 8%")}
          </button>
          <button className="btn sm ghost" onClick={() => dispatch({ t: "listForRent", id: o.id, ask: 0 })}>
            {tr("Take off the market")}
          </button>
        </div>
      </div>
    );
  const a = ask || mk,
    wk = letWaitWeeks(s, o, a),
    cost = officeMonthly(s, o),
    adv = suggestAsk(s, o, mk, (x) => letWaitWeeks(s, o, x));
  if (!open)
    return (
      <div className="row small" style={{ gap: 8 }}>
        <button className="btn sm" disabled={!!why} title={why || undefined} onClick={() => setOpen(true)}>
          {sub ? tr("Sublet it out…") : tr("Rent it out…")}
        </button>
        <span className="dim tiny">
          {why ||
            tr("Market rent ≈ {{v0}}/month for {{m2}} m² ({{v2}})", { v0: fmt$(mk), m2: o.m2, v2: tx(condOf(o.cond).l).toLowerCase() })}
        </span>
      </div>
    );
  return (
    <div className="stack small" style={{ gap: 6, background: "var(--panel2)", borderRadius: 8, padding: 10 }}>
      <div className="row between">
        <b>{sub ? tr("Sublet {{name}}", { name: officeName(o) }) : tr("Rent out {{name}}", { name: officeName(o) })}</b>
        <button className="btn sm ghost" onClick={() => setOpen(false)}>
          {tr("Close")}
        </button>
      </div>
      {why ? (
        <span className="warn">{why}</span>
      ) : (
        <>
          <div className="row" style={{ gap: 8 }}>
            <span className="mute">{tr("Asking rent")}</span>
            <input
              type="number"
              step={50}
              value={a}
              onChange={(e) => setAsk(+e.target.value)}
              style={{ width: 110 }}
              aria-label={tr("Asking rent per month")}
            />
            <span className="dim">
              {tr("market ≈ {{v0}} · {{v1}} · expect ≈ {{v2}} weeks", {
                v0: fmt$(mk),
                v1: a > mk * 1.1 ? tr("above market") : a < mk * 0.92 ? tr("below market") : tr("at market"),
                v2: wk < 2 ? "1–2" : Math.round(wk),
              })}
            </span>
          </div>
          {adv && (
            <div className="row" style={{ gap: 8 }}>
              <span className="mute">
                {tr("{{who}} suggests asking", { who: adv.who })} <b className="num">{fmt$(adv.ask)}</b>
                {sub
                  ? tr(": the best rent over the sublease once the wait is counted.")
                  : tr(": the best rent over a 5-year lease once the wait is counted.")}
              </span>
              {a !== adv.ask && (
                <button className="btn sm ghost" onClick={() => setAsk(adv.ask)}>
                  {tr("Use it")}
                </button>
              )}
            </div>
          )}
          {!adv && <span className="dim tiny">{tr("An accountant would suggest the best asking rent.")}</span>}
          <div className="row between">
            <span className="mute">{tr("Your costs on it")}</span>
            <span className="num">
              {tr("{{cost}}/month", { cost: fmt$(cost) })} {o.own ? tr("(mortgage, tax, upkeep)") : tr("(your rent to the landlord)")}
            </span>
          </div>
          <div className="row between">
            <span className="mute">{sub ? tr("Net once sublet") : tr("Net once let")}</span>
            <b className={"num " + (a - cost >= 0 ? "good" : "warn")}>
              {a - cost >= 0 ? "+" : "−"}
              {tr("{{cost}}/month", { cost: fmt$(Math.abs(a - cost)) })}
            </b>
          </div>
          <div className="row">
            <button
              className="btn sm primary"
              onClick={() => {
                dispatch({ t: "listForRent", id: o.id, ask: a });
                setOpen(false);
              }}
            >
              {sub ? tr("Offer it for sublease at {{v0}}/month", { v0: fmt$(a) }) : tr("List it at {{v0}}/month", { v0: fmt$(a) })}
            </button>
          </div>
          <span className="dim tiny">
            {sub
              ? tr(
                  "Subleases need your landlord's consent and run 1–3 years. The higher you ask above market, the longer it sits empty (each 10% over roughly halves the chance per week). Ending a sublease early costs three months' rent.",
                )
              : tr(
                  "Tenants sign 3–10 year leases. The higher you ask above market, the longer it sits empty (each 10% over roughly halves the chance per week). Ending a lease early costs three months' rent.",
                )}
          </span>
        </>
      )}
    </div>
  );
}

/** Your offices as a list: click a row for the full card. */
function OfficeList({ s }: { s: GameState }) {
  const [open, setOpen] = useState("");
  const o = s.offices.find((x) => x.id === open);
  return (
    <>
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <thead>
            <tr>
              <th>{tr("Office")}</th>
              <th>{tr("Type")}</th>
              <th className="r" title={tr("Hybrid people use half a desk, remote people none")}>
                {tr("Desks used")}
              </th>
              <th className="r">{tr("People")}</th>
              <th>{tr("Condition")}</th>
              <th className="r">{tr("Per month")}</th>
              <th>{tr("Status")}</th>
            </tr>
          </thead>
          <tbody>
            {s.offices.map((x) => {
              const cap = officeCap(s, x),
                used = desksUsed(s, x),
                ppl = occupants(s, x),
                net = officeMonthly(s, x) - (x.sublet?.rent ?? 0);
              const st = x.sublet?.whole ? (
                <Pill k="good">{x.own ? tr("Let to {{who}}", { who: x.sublet.who }) : tr("Sublet to {{who}}", { who: x.sublet.who })}</Pill>
              ) : x.letting ? (
                <Pill k="info">
                  {x.own ? tr("For rent · {{v0}}", { v0: fmt$(x.letting.ask) }) : tr("For sublease · {{v0}}", { v0: fmt$(x.letting.ask) })}
                </Pill>
              ) : x.renoUntil && s.day < x.renoUntil ? (
                <Pill k="warn">{tr("Renovating")}</Pill>
              ) : x.sublet ? (
                <Pill>{tr("{{desks}} desks sublet to {{who}}", { desks: x.sublet.desks, who: x.sublet.who })}</Pill>
              ) : used > cap ? (
                <Pill k="bad">{tr("Over capacity")}</Pill>
              ) : null;
              return (
                <tr
                  key={x.id}
                  style={{ cursor: "pointer" }}
                  tabIndex={0}
                  onClick={() => setOpen(x.id)}
                  onKeyDown={(e) => e.key === "Enter" && setOpen(x.id)}
                >
                  <td>
                    <b>{tx(officeName(x))}</b>
                    <div className="dim tiny">
                      {x.label ? <>{tx(x.name)} · </> : null}
                      <Flag cc={cityById(x.city).cc} /> {tx(cityById(x.city).l)}
                      {s.hq === x.id ? tr(" · HQ") : ""}
                    </div>
                    {(() => {
                      const addr = placeAddress(x.city, `${x.kind}:${x.m2}:${x.name}`, "office", x.osmId);
                      return addr ? <div className="tiny muted">{addr}</div> : null;
                    })()}
                  </td>
                  <td className="small">
                    {x.kind === "cowork" ? tr("Coworking") : x.own ? tr("Owned") : tr("Rented")}
                    {x.loan ? tr(" · mortgage") : ""}
                  </td>
                  <td
                    className={"r num " + (used > cap ? "bad" : "")}
                    title={tr("{{length}} on-site × 1 + {{v1}} hybrid × ½", {
                      length: ppl.filter((p) => (p.mode ?? "onsite") === "onsite").length,
                      v1: ppl.filter((p) => p.mode === "hybrid").length,
                    })}
                  >
                    {x.sublet?.whole ? <span className="dim">{tr("let")}</span> : `${+used.toFixed(1)}/${cap}`}
                  </td>
                  <td className="r">
                    <div className="row" style={{ gap: 2, justifyContent: "flex-end", flexWrap: "nowrap" }}>
                      {ppl.slice(0, 6).map((p) => (
                        <Av key={p.id} p={p} />
                      ))}
                      {ppl.length > 6 && <span className="dim small">+{ppl.length - 6}</span>}
                      {!ppl.length && <span className="dim">—</span>}
                    </div>
                  </td>
                  <td className="small">
                    {x.kind === "cowork" ? (
                      <span className="dim">—</span>
                    ) : (
                      <>
                        {tr(condOf(x.cond).l)} <span className="dim">{Math.round(x.cond)}</span>
                      </>
                    )}
                  </td>
                  <td className={"r num " + (net < 0 ? "good" : "")}>
                    {net < 0 ? "+" : ""}
                    {fmt$(Math.abs(net))}
                  </td>
                  <td className="small">{st ?? <span className="dim">—</span>}</td>
                </tr>
              );
            })}
          </tbody>
        </SortableTable>
        <p className="dim tiny" style={{ padding: "6px 12px", margin: 0 }}>
          {tr(
            "Desks used: on-site people take a desk, hybrid people half a desk (they share), remote people none. So 9 on-site and 1 hybrid show as 9.5.",
          )}
        </p>
      </div>
      {o && (
        <CardModal title={tx(officeName(o))} close={() => setOpen("")}>
          <Mine s={s} o={o} />
        </CardModal>
      )}
    </>
  );
}

/** Move everyone at this office to another one in the same country. */
function MoveAll({ s, o }: { s: GameState; o: Office }) {
  const cc = cityById(o.city).cc,
    others = s.offices.filter((x) => x.id !== o.id && cityById(x.city).cc === cc && !x.sublet?.whole);
  const [to, setTo] = useState(""),
    [open, setOpen] = useState(false);
  const n = occupants(s, o).length;
  if (!others.length || !n) return null;
  if (!open)
    return (
      <div className="row small" style={{ gap: 8 }}>
        <button
          className="btn sm"
          onClick={() => {
            setOpen(true);
            setTo(others[0].id);
          }}
        >
          {tr("Move everyone to another office…")}
        </button>
        <span className="dim tiny">
          {tr("{{n}} {{v1}} here · {{length}} other office{{v3}} in {{v4}}", {
            n,
            v1: n === 1 ? tr("person") : tr("people"),
            length: others.length,
            v3: others.length > 1 ? "s" : "",
            v4: CNAME[cc] ?? cc,
          })}
        </span>
      </div>
    );
  const pl = movePlan(s, o.id, to),
    mv = pl?.rows.filter((r) => r.kind === "move") ?? [],
    cost = mv.reduce((t, r) => t + r.cost, 0),
    raise = mv.reduce((t, r) => t + r.sal - r.p.salary, 0);
  return (
    <div className="stack small" style={{ gap: 6, background: "var(--panel2)", borderRadius: 8, padding: 10 }}>
      <div className="row between">
        <b>{tr("Move everyone from {{name}}", { name: officeName(o) })}</b>
        <button className="btn sm ghost" onClick={() => setOpen(false)}>
          {tr("Close")}
        </button>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <span className="mute">{tr("To")}</span>
        <select value={to} onChange={(e) => setTo(e.target.value)} aria-label={tr("Target office")} style={{ width: "auto" }}>
          {others.map((x) => (
            <option key={x.id} value={x.id}>
              {tr("{{name}} · {{l}} · {{v2}} desks free", {
                name: officeName(x),
                l: cityById(x.city).l,
                v2: Math.max(0, Math.floor(officeCap(s, x) - desksUsed(s, x))),
              })}
            </option>
          ))}
        </select>
      </div>
      {pl && (
        <>
          <span>
            {tr("{{length}} change desks{{v1}}{{v2}}{{v3}}.", {
              length: pl.rows.filter((r) => r.kind === "desk").length,
              v1: pl.b.city === o.city ? tr(" (same city)") : "",
              v2: mv.length
                ? tr(" · {{length}} must relocate to {{l}}: each gets an offer at their fair moving salary and may say no", {
                    length: mv.length,
                    l: cityById(pl.b.city).l,
                  })
                : "",
              v3: pl.rows.some((r) => r.kind === "founder")
                ? tr(" · you need a home in {{l}} to come too", { l: cityById(pl.b.city).l })
                : "",
            })}
          </span>
          {mv.length > 0 && (
            <span className="mute">
              {tr("Relocation packages ≈ {{v0}} upfront{{v1}}.", {
                v0: fmt$(cost),
                v1: raise > 0 ? tr(", salaries +{{v0}}/month for those who accept", { v0: fmt$(raise) }) : "",
              })}
            </span>
          )}
          {pl.need > pl.free + 1e-9 && (
            <span className="warn">
              {tr("Needs {{need}} desks, {{v1}} free: the rest stay.", { need: pl.need, v1: Math.max(0, Math.floor(pl.free)) })}
            </span>
          )}
          <div className="row">
            <button
              className="btn primary sm"
              onClick={() => {
                const m = dispatch({ t: "moveEveryone", from: o.id, to });
                if (m) setOpen(false);
              }}
            >
              {tr("Move them")}
            </button>
          </div>
        </>
      )}
    </div>
  );
}
