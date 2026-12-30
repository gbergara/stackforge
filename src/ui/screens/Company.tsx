import { say } from "../../i18n/messages";
import { CNAME } from "../../engine/data/people";
import { homeCc } from "../../engine/data/offices";
import { formLabel } from "../../engine/incorporation";
import { PlaceSearch } from "../PlaceSearch";
import { SortableTable } from "../SortableTable";
import { CompanyRecord, regionName } from "./Record";
import { MaRecord } from "./MaRecord";
import { Legal } from "./Legal";
import { BankPicker } from "../banks";
import { GestorPicker } from "../gestor";
import { incSteps, incTotal, registrationFunds, regPlaces } from "../../engine/incorporation";
import { ADDRESS_FEE, eresFee, eresOpen, eresReady } from "../../engine/eresidency";
import { ERES_SUB } from "../../engine/employment";
import { dateStr } from "../../engine/core";
import { tr, perLang, tx } from "../../i18n";
import { AllHands } from "./AllHands";
import { GearPic } from "../pics";
import { StatBars, scale, type Stat } from "../statbars";
import { Employment } from "./Employment";
import { Leadership } from "./Leadership";
import { CareerPaths } from "./CareerPaths";
import { Subsidiaries } from "./Acquire";
import { Advisor } from "../Advisor";
import { useDeepTab } from "../kit";
import { useRef, useState } from "react";
import { fmt$ } from "../../engine";
import { FORMS, LAYOUTS } from "../../engine/data/finance";
import { hireBlock } from "../../engine/hiring";
import { Pill, Tabs, Av, type Props } from "../kit";
import { GEAR, PERKS, gearById, gearInYear, type GearCat, type Gear } from "../../engine/data/gear";
import {
  resalePrice,
  usedPCs,
  gearOutput,
  kitFor,
  monMult,
  pcMult,
  pcMultSpeed,
  pcSpeed,
  ergo,
  perkMorale,
  perksMonthly,
  LAYOUT_ORDER,
} from "../../engine/gear";
import { year, type GameState, type Person } from "../../engine";
import { dispatch } from "../store";
import { Offices } from "./Offices";
import { hqCountry, ssLabel } from "../../engine/ledger";
import { flag } from "../../engine/data/people";
import { capacity } from "../../engine/people";
/** Before you register, work things are paid from your personal account. */
const fundsOf = (s: import("../../engine").GameState) => (s.company ? s.cash : s.savings);
import { informalLimit, regFee, fullCuota, plana, backBill, cuota, inspectLambda, M347 } from "../../engine/tax";

const CATS: [GearCat, string][] = perLang(() => [
  ["pc", tr("Computers")],
  ["mon", tr("Monitors")],
  ["desk", tr("Desks")],
  ["chair", tr("Chairs")],
  ["per", tr("Peripherals")],
]);
/** [M130] Bars for a piece of gear: price within what's on sale, what it does, and the change against what the people picked use now. */
export function gearStats(s: GameState, g: Gear, ppl: Person[], n: number, cat: GearCat, pLo: number, pHi: number): Stat[] {
  const avg = (f: (p: Person) => number) => (ppl.length ? ppl.reduce((t, p) => t + f(p), 0) / ppl.length : 0);
  const vs = (d: number, unit = "%") =>
    Math.round(d) === 0 ? tr("same as now") : tr("{{v0}}{{v1}}{{unit}}", { v0: d > 0 ? "+" : "−", v1: Math.abs(Math.round(d)), unit });
  const price: Stat = {
    l: tr("Price"),
    v: scale(g.price * (cat === "mon" ? n : 1), pLo * 0.8, pHi * (cat === "mon" ? n : 1)),
    txt: fmt$(g.price * (cat === "mon" ? n : 1)),
    good: false,
    tip: tr("Each, against the others on sale this year"),
  };
  if (cat === "pc") {
    const v = pcSpeed(s, g.id),
      d = (pcMultSpeed(v) - avg((p) => pcMult(s, p))) * 100;
    return [
      price,
      {
        l: tr("Speed"),
        v: Math.min(1, v / 1.5),
        txt: `${Math.round(v * 100)}%`,
        good: true,
        tip: tr(
          "Speed against this year's standard new machine (100%). It falls as years pass; 50% is half as fast. Formula: output ×(1 + 0.06·log₂ speed), clamped 0.82–1.08 (Doherty & Thadani 1982).",
        ),
      },
      {
        l: tr("Output vs now"),
        v: scale(d, -12, 12),
        txt: vs(d),
        good: true,
        tip: tr(
          "Work per day compared with the computers the selected people use now, computer alone (not screen or heat): ×(1 + 0.06·log₂ speed), clamped 0.82–1.08.",
        ),
      },
      {
        l: tr("Portable"),
        v: g.form === "laptop" || g.form === "netbook" ? 1 : 0.05,
        txt: g.form === "laptop" ? "laptop" : g.form === "netbook" ? "netbook" : tr("desk only"),
        good: true,
      },
    ];
  }
  if (cat === "mon") {
    const m = (p: Person) => monMult(s, { ...p, gear: { ...p.gear, mon: g.id, monN: n } }),
      d = (avg(m) - avg((p) => monMult(s, p))) * 100;
    return [
      price,
      {
        l: tr("Screen"),
        v: scale((g.inch ?? 15) * Math.sqrt(n), 12, 48),
        txt: `${n > 1 ? `${n} × ` : ""}${g.inch}" ${g.panel}`,
        good: true,
        tip: tr("Screen space; CRTs show a little less than their size"),
      },
      {
        l: tr("Output factor"),
        v: scale(avg(m), 0.94, 1.1),
        txt: `×${avg(m).toFixed(2)}`,
        good: true,
        tip: tr(
          "Absolute screen factor on work per day against the era's typical screen: ×(1 + 0.04·log₂(area ÷ typical area)), clamped 0.94–1.10 (Czerwinski et al. 2003). Not a change against the screens you use now.",
        ),
      },
      {
        l: tr("Output vs now"),
        v: scale(d, -8, 8),
        txt: vs(d),
        good: true,
        tip: tr("Work per day compared with the screens the selected people use now, not the absolute factor on the row above."),
      },
    ];
  }
  const e = g.ergo ?? 0,
    now = avg((p) => gearById(p.gear[cat]).ergo ?? 0),
    fat = (e + (g.stand ? 1 : 0)) * 3;
  return [
    price,
    {
      l: tr("Ergonomics"),
      v: e / 3,
      txt: `${e}/3`,
      good: true,
      tip: tr(
        "Ergonomics points from chair, desk and peripherals (max 8). Each point slows fatigue build-up by 3% and lowers sick-day odds by 8% (Amick et al. 2003).",
      ),
    },
    {
      l: tr("Less fatigue"),
      v: fat / 12,
      txt: fat ? `−${fat}%` : tr("none"),
      good: true,
      tip: g.stand
        ? tr("Slows fatigue build-up by 3% per ergonomics point, plus 3% for standing (Pronk et al. 2012).")
        : tr("Slows fatigue build-up by 3% per ergonomics point."),
    },
    {
      l: tr("Sick days"),
      v: e / 3,
      txt: e ? `−${e * 8}%` : tr("none"),
      good: true,
      tip: tr("Lowers sick-day odds by 8% per ergonomics point (Amick et al. 2003)."),
    },
    { l: tr("Ergonomics vs now"), v: scale(e - now, -3, 3), txt: vs(e - now, " pts"), good: true },
  ];
}
function SpareRow({ s, g, count }: { s: GameState; g: Gear; count: number }) {
  const [recipient, setRecipient] = useState("");
  const eligible = s.people.filter((p) => p.gear[g.cat] !== g.id || (g.cat === "mon" && p.gear.monN === 1));
  const who = eligible.some((p) => p.id === recipient) ? recipient : "";
  const item = [g.brand, tx(g.name)].join(" ");
  return (
    <div className="row wrap">
      <b>{tr("{{count}} × {{item}}", { count, item })}</b>
      <select
        aria-label={tr("Recipient for {{item}}", { item })}
        style={{ width: "auto" }}
        value={who}
        onChange={(e) => setRecipient(e.target.value)}
      >
        <option value="">{tr("Choose a person")}</option>
        {eligible.map((p) => (
          <option key={p.id} value={p.id}>
            {p.founder ? tr("You") : p.name}
          </option>
        ))}
      </select>
      <button className="btn sm" disabled={!who} onClick={() => dispatch({ t: "assignSpare", who, id: g.id })}>
        {tr("Assign")}
      </button>
      <button className="btn sm" onClick={() => dispatch({ t: "sellSpare", id: g.id })}>
        {tr("Sell · {{v0}}", { v0: fmt$(resalePrice(s, g)) })}
      </button>
    </div>
  );
}
export function Upgrades({ s, part }: { s: GameState; part: "gear" | "perks" }) {
  const [cat, setCat] = useDeepTab<GearCat>("gear", "pc");
  const [selected, setWho] = useState("all");
  const who = s.people.some((p) => p.id === selected) ? selected : "all";
  const buyer = useRef<HTMLSelectElement>(null);
  const stock = Object.entries(s.spares ?? {});
  const [n, setN] = useState(1);
  const yr = year(s);
  const items = gearInYear(cat, yr).sort((a, b) => a.price - b.price);
  const soon = GEAR.filter((g) => g.cat === cat && g.from > yr)
    .sort((a, b) => a.from - b.from)
    .slice(0, 3);
  const ppl = who === "all" ? s.people : s.people.filter((p) => p.id === who);
  const kit = kitFor(s);
  const pLo = Math.min(...items.map((g) => g.price)),
    pHi = Math.max(...items.map((g) => g.price));
  return (
    <div className="stack" style={{ gap: 14 }}>
      {part === "gear" && (
        <>
          <div className="card pad0 scroll" style={{ maxHeight: 250 }}>
            <SortableTable className="table">
              <thead>
                <tr>
                  <th>{tr("Person")}</th>
                  <th>{tr("Computer")}</th>
                  <th>{tr("Screen")}</th>
                  <th>{tr("Desk · chair · peripherals")}</th>
                  <th
                    className="r"
                    title={tr("Gear effect is the output factor: computer × screen × heat. Desk, chair and peripherals are not included.")}
                  >
                    {tr("Gear effect")}
                  </th>
                  <th>{tr("Shop")}</th>
                </tr>
              </thead>
              <tbody>
                {s.people.map((p) => {
                  const c = gearById(p.gear.pc),
                    m = gearById(p.gear.mon);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div className="who">
                          <Av p={p} />
                          <b>{p.founder ? tr("You") : p.name}</b>
                        </div>
                      </td>
                      <td className="small">
                        {c.brand} {tx(c.name)}
                        <div
                          className={"tiny " + (pcSpeed(s, p.gear.pc) < 0.5 ? "bad" : "dim")}
                          title={tr(
                            "Speed is against this year's standard new machine. The output factor includes the computer only, before screen and heat.",
                          )}
                        >
                          {tr("Speed {{v0}}% of this year's standard · output ×{{v1}}", {
                            v0: Math.round(pcSpeed(s, p.gear.pc) * 100),
                            v1: pcMultSpeed(pcSpeed(s, p.gear.pc)).toFixed(2),
                          })}
                        </div>
                      </td>
                      <td className="small">
                        {p.gear.monN > 1 ? `${p.gear.monN} × ` : ""}
                        {m.brand} {tx(m.name)}
                      </td>
                      <td className="small">
                        {tx(gearById(p.gear.desk).name)} · {tx(gearById(p.gear.chair).name)} · {tx(gearById(p.gear.per).name)}
                        <div
                          className="dim tiny"
                          title={tr(
                            "Desk, chair and peripherals add ergonomics. They slow fatigue by 3% per point, cut sick-day odds by 8% per point and add morale; they do not change the output factor.",
                          )}
                        >
                          {tr("ergonomics {{v0}}/8", { v0: ergo(p) })}
                        </div>
                      </td>
                      <td
                        data-sort={gearOutput(s, p)}
                        className={"r num " + (gearOutput(s, p) < 0.95 ? "bad" : gearOutput(s, p) > 1.03 ? "good" : "")}
                        title={tr(
                          "Output factor = computer × screen × heat. Desk, chair and peripherals are not included: they affect fatigue, sick days and morale.",
                        )}
                      >
                        {tr("×{{v0}}", { v0: gearOutput(s, p).toFixed(2) })}
                      </td>
                      <td>
                        <button
                          className="btn sm"
                          aria-label={p.founder ? tr("Upgrade your equipment") : tr("Upgrade equipment for {{name}}", { name: p.name })}
                          onClick={() => {
                            setWho(p.id);
                            buyer.current?.focus();
                            buyer.current?.scrollIntoView({ block: "center" });
                          }}
                        >
                          {tr("Upgrade")}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </SortableTable>
          </div>
          <details className="card">
            <summary>{tr("Storeroom ({{count}})", { count: stock.reduce((a, [, n]) => a + n, 0) })}</summary>
            <div className="stack scroll" style={{ maxHeight: 250 }}>
              <p className="small dim">
                {tr("Replaced equipment and items returned by departing staff go here. Assign or sell one item at a time.")}
              </p>
              {stock.map(([id, count]) => (
                <SpareRow key={id} s={s} g={gearById(id)} count={count} />
              ))}
            </div>
          </details>
          <div className="card stack">
            <div className="row between">
              <Tabs tabs={CATS} cur={cat} set={setCat} />
              <label className="row small">
                <span className="mute">{tr("Buy for")}</span>
                <select ref={buyer} value={who} onChange={(e) => setWho(e.target.value)} style={{ width: "auto" }}>
                  <option value="all">{tr("Everyone ({{length}})", { length: s.people.length })}</option>
                  {s.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.founder ? tr("You") : p.name}
                    </option>
                  ))}
                </select>
                {cat === "mon" && (
                  <select value={n} onChange={(e) => setN(+e.target.value)} style={{ width: "auto" }} aria-label={tr("Screens per person")}>
                    <option value={1}>{tr("1 screen each")}</option>
                    <option value={2}>{tr("2 screens each")}</option>
                  </select>
                )}
              </label>
            </div>
            <div className="gear">
              {items.map((g) => {
                const owned = ppl.every((p) =>
                  cat === "mon" ? p.gear.mon === g.id && p.gear.monN === n : (p.gear[cat] ?? "nokit") === g.id,
                );
                const count = ppl.filter((p) =>
                  cat === "mon" ? !(p.gear.mon === g.id && p.gear.monN === n) : p.gear[cat] !== g.id,
                ).length;
                const cost = g.price * (cat === "mon" ? n : 1) * count;
                return (
                  <div
                    key={g.id}
                    className="gitem"
                    aria-current={kit[cat].id === g.id}
                    style={{ display: "flex", flexDirection: "column", gap: 6 }}
                  >
                    <GearPic g={g} size={72} />
                    <span className="brand2">
                      {g.brand} · {g.from}
                    </span>
                    <b>{tx(g.name)}</b>
                    <span className="small mute gnote" title={tx(g.note)}>
                      {tx(g.note)}
                      {g.stand ? tr(" Sit/stand.") : ""}
                    </span>
                    <StatBars compact stats={gearStats(s, g, ppl, n, cat, pLo, pHi)} />
                    <div className="gact">
                      <button
                        className="btn sm primary"
                        disabled={owned || fundsOf(s) < cost}
                        onClick={() => dispatch({ t: "buyGear", who, id: g.id, n })}
                      >
                        {owned ? tr("Owned") : tr("Buy{{v0}} · {{v1}}", { v0: count > 1 ? ` ×${count}` : "", v1: fmt$(cost) })}
                      </button>
                      <div className="gslot">
                        {kit[cat].id === g.id ? (
                          <Pill k="acc">{tr("standard kit for new hires")}</Pill>
                        ) : (
                          <button
                            className="btn sm ghost"
                            onClick={() => dispatch({ t: "setKit", cat, id: g.id, n })}
                            title={tr("New hires get this")}
                          >
                            {tr("Make standard")}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            {cat === "pc" && usedPCs(s).length > 0 && (
              <div className="stack" style={{ gap: 8 }}>
                <div className="cardh">
                  <h3>{tr("Second-hand")}</h3>
                  <span className="mute small">{tr("older models, much cheaper: as fast as the year they came out")}</span>
                </div>
                <div className="gear">
                  {usedPCs(s).map(({ g, price, age }) => {
                    const v = pcSpeed(s, g.id),
                      tgt = who === "all" ? s.people.find((p) => p.founder)! : s.people.find((p) => p.id === who)!,
                      // the same Output as a new machine's card, for the one person it's for
                      d = (pcMultSpeed(v) - pcMultSpeed(pcSpeed(s, tgt.gear.pc))) * 100;
                    return (
                      <div key={g.id} className="gitem" style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                        <GearPic g={g} size={64} />
                        <span className="brand2">{tr("{{brand}} · {{from}} · used", { brand: g.brand, from: g.from })}</span>
                        <b>{tx(g.name)}</b>
                        <StatBars
                          compact
                          stats={[
                            {
                              l: tr("Price"),
                              v: scale(price, 0, g.price),
                              txt: `${fmt$(price)}`,
                              good: false,
                              tip: tr("New it cost {{v0}}", { v0: fmt$(g.price) }),
                            },
                            {
                              l: tr("Speed"),
                              v: Math.min(1, v),
                              txt: `${Math.round(v * 100)}%`,
                              good: true,
                              tip: tr("Speed against this year's standard new machine (100%)."),
                            },
                            {
                              l: tr("Output vs now"),
                              v: scale(d, -12, 12),
                              txt:
                                Math.round(d) === 0
                                  ? tr("same as now")
                                  : tr("{{v0}}{{v1}}{{unit}}", { v0: d > 0 ? "+" : "−", v1: Math.abs(Math.round(d)), unit: "%" }),
                              good: true,
                              tip: tgt.founder
                                ? tr("Work per day compared with the machine you use now, computer alone.")
                                : tr("Work per day compared with the machine {{name}} uses now, computer alone.", {
                                    name: tgt.name.split(" ")[0],
                                  }),
                            },
                            {
                              l: tr("Age"),
                              v: scale(age, 0, 6),
                              txt: age === 1 ? tr("1 year") : tr("{{n}} years", { n: age }),
                              good: false,
                            },
                          ]}
                        />
                        <span className="dim tiny">
                          {tr("{{v0}} · for {{v1}}", {
                            v0: g.form === "laptop" ? tr("Laptop") : g.form === "netbook" ? tr("Netbook") : tr("Desktop"),
                            v1: tgt.founder ? tr("you") : tgt.name.split(" ")[0],
                          })}
                        </span>
                        <button
                          className="btn sm primary"
                          disabled={tgt.gear.pc === g.id || fundsOf(s) < price}
                          onClick={() => dispatch({ t: "buyUsed", id: g.id, who: tgt.id })}
                        >
                          {tr("Buy used · {{v0}}", { v0: fmt$(price) })}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
            {soon.length > 0 && (
              <p className="dim small">
                {tr("Coming later:")} {soon.map((g) => `${g.brand} ${tx(g.name)} (${g.from})`).join(" · ")}
              </p>
            )}
            <p className="mute small">
              {cat === "pc"
                ? tr(
                    "Speed is 100% for a standard new machine bought this year and drops as years pass. Output vs now is work per day against the computers the selected people use now: ×(1 + 0.06·log₂ speed), clamped 0.82–1.08 (Doherty & Thadani 1982).",
                  )
                : cat === "mon"
                  ? tr(
                      "Output factor is an absolute screen multiplier against the era's typical screen: ×(1 + 0.04·log₂(area ÷ typical area)), clamped 0.94–1.10 (Czerwinski et al. 2003). Output vs now compares it with the screens the selected people use now.",
                    )
                  : tr(
                      "Ergonomics points come from chair, desk and peripherals (max 8). Each point slows fatigue build-up by 3% and cuts sick-day odds by 8%; standing desks add another 3% fatigue relief. They add 0.5 morale per point.",
                    )}
            </p>
            <p className="mute small">
              {tr("Gear effect in the table is the output factor: computer × screen × heat. Desk, chair and peripherals are not included.")}
            </p>
            <span className="mute small">
              {cat === "pc"
                ? tr("Your computer output factor: ×{{v0}}.", { v0: pcMult(s, s.people[0]).toFixed(2) })
                : cat === "mon"
                  ? tr("Your screen output factor: ×{{v0}}.", { v0: monMult(s, s.people[0]).toFixed(2) })
                  : tr("Your ergonomics: {{v0}}/8.", { v0: ergo(s.people[0]) })}
            </span>
          </div>
        </>
      )}
      {part === "perks" && (
        <div className="card stack">
          <div className="cardh">
            <h3>{tr("Office perks")}</h3>
            <span className="mute small">
              {tr("morale +{{v0}} · {{v1}}/month running costs", { v0: perkMorale(s), v1: fmt$(perksMonthly(s)) })}
            </span>
          </div>
          <div className="gear">
            {PERKS.filter((k) => k.from <= yr).map((k) => {
              const ownd = s.perks.includes(k.id),
                lock = LAYOUT_ORDER[s.layout] < LAYOUT_ORDER[k.minLayout];
              return (
                <div key={k.id} className="gitem" aria-current={ownd}>
                  <span className="brand2">{k.group}</span>
                  <b>{tx(k.name)}</b>
                  <span className="small mute gnote" title={tx(k.note)}>
                    {tx(k.note)}
                  </span>
                  <StatBars
                    compact
                    stats={[
                      {
                        l: tr("Price"),
                        v: scale(k.price, 0, Math.max(...PERKS.filter((x) => x.from <= yr).map((x) => x.price))),
                        txt: fmt$(k.price),
                        good: false,
                        tip: tr("One-off cost"),
                      },
                      {
                        l: tr("Monthly"),
                        v: scale(k.monthly ?? 0, 0, Math.max(1, ...PERKS.filter((x) => x.from <= yr).map((x) => x.monthly ?? 0))),
                        txt: k.monthly ? `${fmt$(k.monthly)}/mo` : "none",
                        good: false,
                        tip: tr("Running costs"),
                      },
                      { l: tr("Morale"), v: scale(k.morale, 0, Math.max(...PERKS.map((x) => x.morale))), txt: `+${k.morale}`, good: true },
                    ]}
                  />
                  <button
                    className="btn sm"
                    disabled={ownd || lock || fundsOf(s) < k.price}
                    onClick={() => dispatch({ t: "buyPerk", id: k.id })}
                  >
                    {ownd
                      ? tr("Owned")
                      : lock
                        ? k.minLayout === "office"
                          ? tr("Needs an office")
                          : tr("Needs coworking")
                        : tr("Buy · {{v0}}", { v0: fmt$(k.price) })}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

const y0 = (s: GameState) => year(s);
function TaxBox({ s }: { s: GameState }) {
  const y = year(s),
    cc = homeCc(s),
    lim = informalLimit(y, cc),
    f = s.informal,
    pl = s.informal.owed > 0 || cc !== "ES" ? null : plana(y),
    fee = regFee(s),
    bill = backBill(s, 0.1, 0);
  return (
    <div className="stack small" style={{ gap: 6 }}>
      <span className="mute">
        {cc === "ES" ? (
          <>
            {tr("Freelancing unregistered is tolerated up to one year of minimum wage:")} <b>{fmt$(lim)}</b>{" "}
          </>
        ) : lim > 0 ? (
          <>
            {tr("In {{country}} you may freelance unregistered up to", { country: tr(CNAME[cc] ?? cc) })} <b>{fmt$(lim)}</b>{" "}
          </>
        ) : (
          <>{tr("In {{country}} any freelance work must be registered", { country: tr(CNAME[cc] ?? cc) })} </>
        )}
        {tr("in {{y}}. Big clients only hire registered suppliers.", { y })}
      </span>
      <div className="row between">
        <span>{tr("Unregistered income this year")}</span>
        <span className={"num " + (f.inc > lim ? "bad" : "")}>
          {fmt$(f.inc)} / {fmt$(lim)}
        </span>
      </div>
      <div className="bar">
        <i
          style={{
            width: `${lim > 0 ? Math.min(100, (100 * f.inc) / lim) : f.inc > 0 ? 100 : 0}%`,
            background: f.inc > lim ? "var(--bad)" : f.inc > lim * 0.75 ? "var(--warn)" : "var(--good)",
          }}
        />
      </div>
      {bill.total > 0 && (
        <div className="alert bad">
          <div>
            <b>{tr("You owe {{v0}} if you register now", { v0: fmt$(bill.total) })}</b>
            <p>
              {tr(
                "{{v0}} months of social security plus tax on {{v1}}, with a 10% surcharge. {{length}} clients have paid you over {{v3}} and will report it to Hacienda: inspection risk ≈{{v4}}% a year. If caught: 20% surcharge and a 50% tax penalty.",
                {
                  v0: f.owed.toFixed(1),
                  v1: fmt$(f.untaxed),
                  length: Object.values(f.by).filter((v) => v > M347).length,
                  v3: fmt$(M347),
                  v4: Math.round(100 * (1 - Math.exp(-inspectLambda(s)))),
                },
              )}
            </p>
          </div>
        </div>
      )}
      <span className="mute">
        {tr("Once registered you pay self-employed social security ({{scheme}}):", { scheme: fee.name })}{" "}
        {pl ? (
          <>
            <b>{tr("{{cost}}/month", { cost: fmt$(pl.fee) })}</b>{" "}
            {tr("for {{months}} months (new-registrant flat rate), then", { months: pl.months })}{" "}
          </>
        ) : null}
        <b>{tr("{{v}}/month", { v: fmt$(fee.v) })}</b>.
      </span>
    </div>
  );
}

/** [M148] Estonia's e-Residency: what it's for, applying, the card */
export function EresBox({ s }: { s: GameState }) {
  if (hqCountry(s) === "EE") return null;
  // [#79] before it existed: say when it comes
  if (!eresOpen(s))
    return (
      <p className="small mute" style={{ marginTop: 6 }}>
        {tr("Estonia's e-Residency opens on 1 December 2014: then you can run an Estonian company online from anywhere.")}
      </p>
    );
  const ready = eresReady(s),
    co = !!s.company;
  return (
    <details className="small" style={{ marginTop: 6 }}>
      <summary>
        {ready
          ? tr("You're an Estonian e-resident")
          : s.eres
            ? tr("e-Residency: card on its way (ready {{d}})", { d: dateStr(s, s.eres.ready) })
            : co
              ? tr("Become an Estonian e-resident")
              : tr("Register in Estonia instead? (e-Residency)")}
      </summary>
      <div className="stack" style={{ gap: 6, marginTop: 6 }}>
        {co ? (
          <span className="mute">
            {tr(
              "An Estonian digital ID lets you open an Estonian company (OÜ) online alongside yours, in about {{days}} days for {{fee}} (state fee and a year of legal address), instead of a local setup through lawyers: then you can employ people in Estonia, or bill EU clients from an EU company. It's still taxed where it's managed from.",
              { days: ERES_SUB.days, fee: fmt$(ERES_SUB.fee) },
            )}
            {ready ? " " + tr("Open it in Company → Employment → Your legal entities.") : ""}
          </span>
        ) : (
          <>
            <span className="mute">
              {tr(
                "An Estonian digital ID lets you found and run an Estonian company (OÜ) online: EU company, online banking, digital signatures, 0% tax on profits kept in the company. But a company is taxed where it's run: from your home in {{home}} it pays {{home}}'s corporate tax, and you also pay for a contact person and legal address in Estonia (about {{v}} a year).",
                { home: regionName(hqCountry(s)), v: fmt$(ADDRESS_FEE) },
              )}
            </span>
            <span className="mute">
              {tr("Most useful if you'll move or run the business from Estonia, or you're outside the EU and want an EU company.")}
            </span>
          </>
        )}
        {!s.eres && (
          <button className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => dispatch({ t: "applyEres" })}>
            {tr("Apply ({{v}} state fee)", { v: fmt$(eresFee(s)) })}
          </button>
        )}
      </div>
    </details>
  );
}
/** [M145] the registration under way, as a checklist with dates */
function IncorpList({ s }: { s: GameState }) {
  const p = s.incorp!;
  let t = p.start;
  return (
    <div className="stack" style={{ padding: "0 0 12px 38px", gap: 8 }} aria-live="polite">
      <b>
        {p.conv ? tr("Changing {{name}}'s legal form", { name: p.name }) : tr("Registering {{name}}", { name: p.name })} ·{" "}
        {formLabel(s, p.form)}
      </b>
      <ol className="tline">
        {p.steps.map((st, i) => {
          const from = st.start ?? t,
            due = from + st.days;
          t = st.done ?? due;
          const cur = st.done == null && (i === 0 || p.steps[i - 1].done != null);
          return (
            <li key={st.id}>
              <b>
                {st.done != null
                  ? `✓ ${dateStr(s, st.done)}`
                  : cur
                    ? tr("In progress · until {{d}}", { d: dateStr(s, due) })
                    : tr("Expected {{d}}", { d: dateStr(s, due) })}
              </b>
              <span>
                {say(st.l)}
                {st.fee ? ` · ${fmt$(st.fee)}` : ""}
              </span>
            </li>
          );
        })}
      </ol>
      <button className="btn sm ghost" style={{ alignSelf: "flex-start" }} onClick={() => dispatch({ t: "cancelRegister" })}>
        {tr("Cancel registration")}
      </button>
    </div>
  );
}
/** [#88] a step of the paperwork checklist (outside the screen so it isn't remounted every render) */
const Step = ({ done, title, children }: { done: boolean; title: string; children?: React.ReactNode }) => (
  <div className="step">
    <span className={"dot" + (done ? " done" : "")}>{done ? "✓" : ""}</span>
    <div className="stack" style={{ gap: 6 }}>
      <b>{title}</b>
      {!done && children}
    </div>
  </div>
);
export function Company({ s, go }: Props) {
  type CompanyTab =
    "offices" | "paper" | "record" | "gear" | "perks" | "lead" | "career" | "subs" | "ma" | "allhands" | "employment" | "legal" | "advisor";
  const ALL: CompanyTab[] = [
    "lead",
    "advisor",
    "career",
    "legal",
    "employment",
    "offices",
    "allhands",
    "gear",
    "perks",
    "subs",
    "ma",
    "paper",
    "record",
  ];
  const [raw, setRaw] = useDeepTab<CompanyTab>("company", s.company ? "lead" : "paper");
  const tab = s.company ? (ALL.includes(raw) ? raw : "paper") : "paper";
  const [name, setName] = useState(s.company?.name ?? "Halfbyte Labs");
  const [where, setWhere] = useState(hqCountry(s));
  const fi = FORMS.findIndex((f) => f.id === s.company?.form);
  return (
    <>
      <div className="head">
        <div>
          <div className="eyebrow">
            {s.offices.length
              ? tr("{{length}} {{v1}} · {{v2}} desks", {
                  length: s.offices.length,
                  v1: s.offices.length === 1 ? tr("office") : tr("offices"),
                  v2: capacity(s),
                })
              : tr("Working from home")}
          </div>
          <h1>{tr("Company")}</h1>
        </div>
      </div>
      {!s.company && (
        <p className="small mute">
          {tr("Until you register a business there's only the paperwork here. Your own computer is on Personal → Equipment.")}
        </p>
      )}
      <Tabs
        groups={
          s.company
            ? [
                [tr("Direction"), 4],
                [tr("Workplace"), 3],
                [tr("Law and paperwork"), 3],
                [tr("Group and history"), 3],
              ]
            : undefined
        }
        tabs={
          !s.company
            ? [["paper", tr("Paperwork")]]
            : [
                ["lead", tr("Leadership")],
                ["advisor", tr("Advisor")],
                ["allhands", tr("All hands")],
                ["career", tr("Career paths")],
                ["offices", tr("Offices")],
                ["gear", tr("Equipment")],
                ["perks", tr("Perks")],
                ["legal", tr("Legal")],
                ["employment", tr("Employment")],
                ["paper", tr("Paperwork")],
                ["subs", tr("Subsidiaries")],
                ["ma", tr("Acquisitions")],
                ["record", tr("Company record")],
              ]
        }
        cur={tab}
        set={(v) => setRaw(v as CompanyTab)}
      />
      {tab === "record" ? (
        <CompanyRecord s={s} />
      ) : tab === "allhands" ? (
        <AllHands s={s} go={go} />
      ) : tab === "lead" ? (
        <Leadership s={s} />
      ) : tab === "advisor" ? (
        <Advisor s={s} go={go} />
      ) : tab === "career" ? (
        <CareerPaths s={s} />
      ) : tab === "subs" ? (
        <Subsidiaries s={s} buy />
      ) : tab === "ma" ? (
        <MaRecord s={s} />
      ) : tab === "legal" ? (
        <Legal s={s} />
      ) : tab === "employment" ? (
        <Employment s={s} />
      ) : tab === "offices" ? (
        <Offices s={s} />
      ) : tab === "gear" || tab === "perks" ? (
        <Upgrades s={s} part={tab} />
      ) : (
        <div className="grid g2">
          <div className="card">
            <h3>{tr("From freelancer to company")}</h3>
            <div className="steps">
              <Step done={s.gigsDone > 0} title={tr("Finish your first client job")}>
                <button className="btn sm" onClick={() => go("work")}>
                  {tr("See offers")}
                </button>
              </Step>
              <Step
                done={!!s.company}
                title={s.company ? `${tx(s.company.name)} · ${formLabel(s, FORMS[fi].id)}` : tr("Register a business")}
              >
                <TaxBox s={s} />
                <div className="field">
                  <label htmlFor="cname">{tr("Company name")}</label>
                  <input id="cname" type="text" maxLength={28} value={name} onChange={(e) => setName(e.target.value)} />
                </div>
                {regPlaces(s, "llc").length > 1 && (
                  <div className="field">
                    <label htmlFor="ccreg">{tr("Register in")}</label>
                    <PlaceSearch allowed={regPlaces(s, "llc")} pick={(cc) => setWhere(cc)} />
                    <select id="ccreg" value={where} onChange={(e) => setWhere(e.target.value)}>
                      {regPlaces(s, "llc").map((c) => (
                        <option key={c} value={c}>
                          {flag(c)} {regionName(c)}
                          {c === "EE" ? ` · ${tr("e-Residency")}` : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {!s.company && <EresBox s={s} />}
              </Step>
              {s.incorp ? (
                <IncorpList s={s} />
              ) : (
                <div className="stack" style={{ padding: "0 0 12px 38px" }}>
                  {FORMS.map((f, i) => {
                    if (i <= fi) return null;
                    const st = incSteps(
                        s,
                        f.id,
                        f.id !== "sole" && where === "EE" ? "EE" : undefined,
                        f.id !== "sole" && where === "EE" ? "tll" : undefined,
                      ),
                      { days, fee } = incTotal(st);
                    return (
                      <button
                        key={f.id}
                        className="btn"
                        style={{ justifyContent: "space-between", whiteSpace: "normal", textAlign: "left" }}
                        disabled={registrationFunds(s) < fee}
                        title={
                          registrationFunds(s) < fee
                            ? tr("You need {{v0}}; you have {{v1}}", { v0: fmt$(fee), v1: fmt$(registrationFunds(s)) })
                            : undefined
                        }
                        onClick={() => dispatch({ t: "register", name, form: f.id, cc: f.id === "sole" ? undefined : where })}
                      >
                        <span>
                          <b>
                            {s.company ? tr("Convert to ") : ""}
                            {formLabel(s, f.id, where)}
                          </b>
                          <br />
                          <span className="mute small" style={{ fontWeight: 400 }}>
                            {tr(f.note)}
                          </span>
                          <br />
                          <span className="small" style={{ fontWeight: 400 }}>
                            {days ? tr("{{n}} steps · about {{d}} days", { n: st.length, d: days }) : tr("Same day")}
                          </span>
                        </span>
                        <span className="num">{fmt$(fee)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
              {s.company && (
                <span className="small mute" style={{ padding: "0 0 10px 38px" }}>
                  {tr("{{v2}}: {{v0}}/month{{v1}}.", {
                    v2: ssLabel(s),
                    v0: fmt$(cuota(s)),
                    v1:
                      s.regDay != null && cuota(s) < fullCuota(y0(s))
                        ? tr(", flat rate until {{v0}} more months", {
                            v0: Math.ceil(((plana(year(s, s.regDay))?.months ?? 0) * 30.4 - (s.day - s.regDay)) / 30),
                          })
                        : "",
                  })}
                </span>
              )}
              <Step done={s.bank} title={tr("Open a business bank account")}>
                <span className="mute small">
                  {tr("Clients trust company invoices: gigs pay 10% more.{{v0}}", {
                    v0:
                      s.company && s.cash < 100 ? tr(" Your new business starts with €0: move money in from Personal → Bank account.") : "",
                  })}
                </span>
                <button className="btn sm" disabled={!s.company} onClick={() => dispatch({ t: "bank" })}>
                  {tr("Open account")}
                </button>
              </Step>
              {s.bank && (
                <div style={{ padding: "0 0 12px 38px" }}>
                  <BankPicker s={s} who="biz" />
                </div>
              )}
              <Step done={s.layout !== "home"} title={tr("Rent coworking desks")}>
                <span className="mute small">{tr("Desks by the month. See the Offices tab for listings.")}</span>
                <button className="btn sm" disabled={!s.bank} onClick={() => dispatch({ t: "cowork" })}>
                  {tr("Rent a desk")}
                </button>
              </Step>
              <Step done={s.people.length > 1} title={tr("Hire your first person")}>
                <span className="mute small">{hireBlock(s) || tr("Post a job, or answer someone who wrote to you.")}</span>
                <button className="btn sm" onClick={() => go("team")}>
                  {tr("Hiring")}
                </button>
              </Step>
              <Step done={s.layout === "office"} title={tr("Move into a real office")}>
                <span className="mute small">{tr("Rent or buy one from the listings on the Offices tab.")}</span>
                <button className="btn sm" onClick={() => setRaw("offices")}>
                  {tr("See listings")}
                </button>
              </Step>
            </div>
          </div>
          <div className="stack" style={{ gap: 16, alignSelf: "start" }}>
            <GestorPicker s={s} />
            <div className="card stack">
              <h3>{tr("Where you stand")}</h3>
              <div className="row between">
                <span className="mute">{tr("Legal form")}</span>
                <span>{s.company ? formLabel(s, FORMS[fi].id) : tr("None (freelancer)")}</span>
              </div>
              {s.company && <EresBox s={s} />}
              <div className="row between">
                <span className="mute">{tr("Bank account")}</span>
                <Pill k={s.bank ? "good" : ""}>{s.bank ? tr("Opened") : tr("No")}</Pill>
              </div>
              <div className="row between">
                <span className="mute">{tr("Workplace")}</span>
                <span>{tr(LAYOUTS[s.layout].l)}</span>
              </div>
              <div className="row between">
                <span className="mute">{tr("People")}</span>
                <span className="num">
                  {s.people.length} / {LAYOUTS[s.layout].cap}
                </span>
              </div>
              <div className="row between">
                <span className="mute">{tr("Reputation")}</span>
                <span className="num">{Math.round(s.rep)}</span>
              </div>
              <p className="mute small">
                {tr(
                  "Coming next: an office market (rent or buy, branches abroad, renovations, subletting), choosing your industry, rivals, funding and research.",
                )}
              </p>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/** [M71] Compare countries before you open an office there. */
