import { homeCc } from "../../engine/data/offices";
import { FamilyCard } from "../familyCard";
import { ageOf, birthYear, isMinor } from "../../engine/age";
import { pitNote } from "../../engine/pit";
import { officeName } from "../../engine/offices";
import { tr, tx } from "../../i18n";
import { CV, JobsForYou } from "./Work";
import { AgentDesk } from "../agents";
import { CarPic, HomePic } from "../pics";
import { StatBars, scale } from "../statbars";
import { agencyById } from "../../engine/agents";
import { buyBlock, buyCheck } from "../../engine/buyRules";
import { myMortgages } from "../../engine/mortgages";
import { MortgagePay } from "../mortgagePay";
import { moveBlock } from "../../engine/residence";
import { PlacePicker, inPlace, type Place } from "../place";
import { MarketViews, sortView, type MarketView } from "../marketview";
// [M120] Life: your money, the homes you own (like offices: buy, then live in, let or keep), the market, your car.
import { PropArchive, PropHistory, ValueBox } from "./PropHistory";
import { homeValue } from "../../engine/valuation";
import { openDeep, useDeepTab } from "../kit";
import { Upgrades } from "./Company";
import { BankPicker } from "../banks";
import { BankHead, BankProducts, OtherLenders, Statement } from "../bankAccount";
import { AccountsCard } from "../accountsCard";
import { extraBalance } from "../../engine/accounts";
import { JobPage } from "../jobPage";
import { hostingOf } from "../../engine/ledger";
import { useState, type ReactNode } from "react";
import { fmt$, fmtK, shortDate, year } from "../../engine";
import { HOMES } from "../../engine/data/life";
import { HOME_CITY } from "../../engine/data/offices";
import { condLabel, homeCities, homeCity, listingLabel, cityPriceF, cityRentF } from "../../engine/homes";
import { Flag } from "../face";
import { CNAME } from "../../engine/data/people";
import { cityById, citiesIn } from "../../engine/data/offices";
import {
  priceOf,
  lodgers,
  homeRent,
  keepTest,
  dailyLiving,
  netPay,
  utilities,
  nextPayday,
  TERMS,
  carCost,
  carValue,
  carsNow,
  homeEquity,
  housingCost,
  income,
  lifeMorale,
  mortgageFor,
  outgoings,
  rentOf,
  moversCost,
} from "../../engine/life";
import { carById } from "../../engine/data/life";
import { buyoutCost, isLet, label, letLoanFor, lets, propEquity, propMonth, rulesOf, type Property } from "../../engine/property";
import type { GameState } from "../../engine";
import { moneyStress } from "../../engine/people";
import { Chart, Pill, Tabs, type Props } from "../kit";
import { dispatch } from "../store";
import { OsmMap } from "../OsmMap";

const sg = (v: number) => (Math.round(Math.abs(v)) === 0 ? "" : v >= 0 ? "+" : "−") + fmt$(Math.abs(v)).replace("−", "");
// [M126] drawn from the home's type, size and condition
const Art = ({ type, small, cond, m2, seed }: { type: string; small?: boolean; cond?: number; m2?: number; seed?: string }) => (
  <HomePic type={type} cond={cond} m2={m2} seed={seed} size={small ? 48 : 60} />
);
const title = (t: string) => t.replace(/^./, (c) => c.toUpperCase());
const place = (c?: string) => {
  const x = cityById(c ?? "bcn");
  return (
    <>
      <Flag cc={x.cc} /> {tx(x.l)}
    </>
  );
};

export function Life({ s }: Props) {
  const [raw, setTab] = useDeepTab<"overview" | "account" | "homes" | "car" | "gear" | "job" | "jobs" | "cv" | "home" | "prop">(
    "life",
    "overview",
  );
  const tab = raw === "home" || raw === "prop" ? "homes" : raw; // old links
  const worth = s.savings + extraBalance(s) + homeEquity(s) + carValue(s) + propEquity(s);
  const mine = lets(s);
  return (
    <>
      <div className="head slim">
        <div>
          <div className="eyebrow">
            {tr("Your private life · morale {{v0}}{{v1}}", { v0: lifeMorale(s) >= 0 ? "+" : "", v1: lifeMorale(s) })}
          </div>
          <h1>{tr("Personal")}</h1>
        </div>
        <span className="eyebrow">{tr("Net worth {{v0}}", { v0: fmtK(worth) })}</span>
      </div>
      <Tabs
        tabs={[
          ["overview", tr("Overview")],
          ["account", tr("Bank account")],
          ["homes", tr("Homes{{v0}}", { v0: mine.length ? ` (${mine.length + (s.home.own ? 1 : 0)})` : "" })],
          ["car", tr("Car")],
          ...(!s.company ? [["gear", tr("Equipment")] as ["gear", string]] : []),
          ...(s.employment ? [["job", tr("My job")] as ["job", string]] : []),
          ["jobs", tr("Jobs for you ({{length}})", { length: s.jobBoard.length })],
          ["cv", tr("My CV")],
        ]}
        cur={tab}
        set={setTab}
      />
      <div className="stack" style={{ maxWidth: 1120, gap: 14 }}>
        {tab === "overview" && <Overview s={s} go={setTab} />}
        {tab === "account" && <Account s={s} />}
        {tab === "homes" && <Homes s={s} />}
        {tab === "car" && <Car s={s} />}
        {tab === "gear" &&
          (s.company ? (
            <p className="small mute">{tr("Your gear is the company's now: Company → Equipment.")}</p>
          ) : (
            <Upgrades s={s} part="gear" />
          ))}
        {tab === "job" && <JobPage s={s} />}
        {tab === "jobs" && <JobsForYou s={s} />}
        {tab === "cv" && <CV s={s} />}
      </div>
    </>
  );
}

/* ---------------- overview ---------------- */
function Overview({ s, go }: { s: GameState; go: (t: "account" | "homes" | "car") => void }) {
  const debts = (s.home.loan?.bal ?? 0) + lets(s).reduce((a, p) => a + (p.loan?.bal ?? 0), 0);
  const parts: [string, number, string][] = [
    [tr("Bank account"), Math.max(0, s.savings), "var(--violet)"],
    [tr("Your home"), Math.max(0, homeEquity(s)), "var(--good)"],
    [tr("Properties"), Math.max(0, propEquity(s)), "var(--cyan)"],
    [tr("Car"), carValue(s), "var(--acc)"],
  ];
  const tot = Math.max(
      1,
      parts.reduce((a, x) => a + x[1], 0),
    ),
    worth = s.savings + extraBalance(s) + homeEquity(s) + carValue(s) + propEquity(s);
  const rents = lets(s).reduce((a, p) => a + propMonth(s, p).net, 0),
    net = income(s) - outgoings(s) + rents;
  const cur = HOMES.find((h) => h.id === s.home.id)!,
    car = s.car && carById(s.car.id),
    mine = lets(s);
  const letN = mine.filter((p) => p.tenant).length;
  return (
    <>
      <section className="lfhero">
        <div className="stack lfmain">
          {/* your age, at a glance: name, age and birth year */}
          <span className="lfage">
            {tr("{{name}}, {{age}} years old · born {{year}}", {
              name: s.people.find((p) => p.founder)?.name ?? tr("You"),
              age: Math.floor(ageOf(s)),
              year: birthYear(s),
            })}
          </span>
          <span className="eyebrow">{tr("Net worth")}</span>
          {isMinor(s) && (
            <span className="small mute">{tr("Under 18: leases, loans, a car and running a company wait until you come of age.")}</span>
          )}
          <b className="lfbig" style={{ color: worth < 0 ? "var(--bad)" : undefined }}>
            {fmt$(worth)}
          </b>
          <div className="lfstack">
            {parts
              .filter((x) => x[1] > 0)
              .map(([l, v, c]) => (
                <i key={l} style={{ width: `${(v / tot) * 100}%`, background: c }} title={`${l}: ${fmt$(v)}`} />
              ))}
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            {parts.map(([l, v, c]) => (
              <span key={l}>
                <i className="ahsw" style={{ background: c, marginLeft: 0 }} /> {l} <b className="num">{fmtK(v)}</b>
              </span>
            ))}
            {debts > 0 && (
              <span className="mute">
                {tr("mortgages owed")} <b className="num">{fmtK(debts)}</b> {tr("(already taken off)")}
              </span>
            )}
          </div>
        </div>
        <div className="lfflow">
          <span className="eyebrow">{tr("Every month")}</span>
          <div className="row between small">
            <span className="mute">{tr("Income")}</span>
            <b className="num good">+{fmt$(income(s))}</b>
          </div>
          <div className="row between small">
            <span className="mute">{tr("Living, home, car")}</span>
            <b className="num">−{fmt$(outgoings(s))}</b>
          </div>
          {mine.length > 0 && (
            <div className="row between small">
              <span className="mute">{tr("Properties (after costs)")}</span>
              <b className={"num " + (rents >= 0 ? "good" : "bad")}>{sg(rents)}</b>
            </div>
          )}
          <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <b>{tr("Net")}</b>
            <b className={"num " + (net >= 0 ? "good" : "bad")}>{sg(net)}</b>
          </div>
          {moneyStress(s) ? (
            <Pill k="bad">{tr("Money worries: output −10%")}</Pill>
          ) : net < 0 ? (
            <Pill k="warn">{tr("Living off savings")}</Pill>
          ) : (
            <Pill k="good">{tr("Saving")}</Pill>
          )}
        </div>
      </section>
      <FamilyCard s={s} />
      <div className="grid g3">
        <button type="button" className="lftile" onClick={() => go("homes")}>
          <Art type={s.home.id} cond={s.home.cond} m2={s.home.m2} seed={(s.home.area ?? "") + s.home.id} />
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{tr("Where you live")}</span>
            <b>{s.home.area ? title(listingLabel({ type: s.home.id, area: s.home.area, m2: s.home.m2 })) : tx(cur.l)}</b>
            <span className="small mute">
              {place(homeCity(s))} ·{" "}
              {s.home.own
                ? s.home.loan
                  ? tr("owned, {{v0}} mortgage left", { v0: fmtK(s.home.loan.bal) })
                  : tr("owned outright")
                : cur.parents
                  ? tr("free, with conditions")
                  : tr("rented, {{v0}}/mo", { v0: fmt$(homeRent(s)) })}
            </span>
            <span className="small">
              {tr("morale {{v0}}{{v1}} (home and car)", { v0: lifeMorale(s) >= 0 ? "+" : "", v1: lifeMorale(s) })}
            </span>
          </div>
        </button>
        <button type="button" className="lftile" onClick={() => go("homes")}>
          <div className="lfart" style={{ background: "linear-gradient(135deg, #2f6f80, #2f6f8055)" }}>
            <span>🔑</span>
          </div>
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{tr("Your properties")}</span>
            <b>
              {mine.length
                ? tr("{{length}} home{{v1}} · {{v2}} equity", {
                    length: mine.length,
                    v1: mine.length === 1 ? "" : "s",
                    v2: fmtK(propEquity(s)),
                  })
                : tr("None yet")}
            </b>
            <span className="small mute">
              {mine.length
                ? tr("{{letN}} let · {{length}} looking for a tenant · {{v2}} empty", {
                    letN,
                    length: mine.filter((p) => !p.tenant && isLet(p)).length,
                    v2: mine.filter((p) => !isLet(p) && !p.tenant).length,
                  })
                : tr("Buy a home on the market, then let it or move in.")}
            </span>
            {mine.length > 0 && (
              <span className={"small " + (rents >= 0 ? "good" : "bad")}>
                {tr("{{v0}}/month after costs, mortgages and tax", { v0: sg(rents) })}
              </span>
            )}
          </div>
        </button>
        <button type="button" className="lftile" onClick={() => go("car")}>
          <div className="lfart" style={{ background: "linear-gradient(135deg, #7a3f3f, #7a3f3f55)" }}>
            <span>{car ? (car.ev ? "🔋" : "🚗") : "🚇"}</span>
          </div>
          <div className="stack" style={{ gap: 2 }}>
            <span className="eyebrow">{tr("Getting around")}</span>
            <b>{car ? `${car.brand} ${tx(car.name)}` : tr("Metro pass")}</b>
            <span className="small mute">
              {car ? tr("worth {{v0}} · {{v1}}/mo to run", { v0: fmt$(carValue(s)), v1: fmt$(carCost(s)) }) : `${fmt$(carCost(s))}/mo`}
            </span>
            {car && <span className="small">{tr("morale +{{mor}}", { mor: car.mor })}</span>}
          </div>
        </button>
      </div>
      <section className="card stack">
        <div className="cardh">
          <h3>{tr("Your account")}</h3>
          <button className="btn sm ghost" onClick={() => go("account")}>
            {tr("Details ›")}
          </button>
        </div>
        <Chart
          h={120}
          series={[{ v: s.hist.savings.length ? s.hist.savings : [s.savings], c: "var(--violet)", name: tr("Your account"), area: true }]}
          fmt={(v) => fmtK(v)}
        />
      </section>
    </>
  );
}

/* ---------------- bank account ---------------- */
function Account({ s }: { s: GameState }) {
  const me = s.people.find((p) => p.founder)!;
  const [pay, setPay] = useState(String(me.salary)),
    [move, setMove] = useState("500");
  const pd = nextPayday(s),
    e = s.employment,
    net = income(s) - outgoings(s);
  const cur = HOMES.find((h) => h.id === s.home.id)!,
    car = s.car && carById(s.car.id);
  const rent = lodgers(s);
  const ownerCosts = s.home.loan
    ? rent
      ? tr("Mortgage, property tax and upkeep, less {{rent}} from lodgers", { rent: fmt$(rent) })
      : tr("Mortgage, property tax and upkeep")
    : rent
      ? tr("Property tax and upkeep (you own it: no rent), less {{rent}} from lodgers", { rent: fmt$(rent) })
      : tr("Property tax and upkeep (you own it: no rent)");
  const [view, setView] = useState<"account" | "switch">("account");
  const views = (
    <div className="seg" role="group" aria-label={tr("Bank account")}>
      <button aria-pressed={view === "account"} onClick={() => setView("account")}>
        {tr("Your account")}
      </button>
      <button aria-pressed={view === "switch"} onClick={() => setView("switch")}>
        {tr("Change bank")}
      </button>
    </div>
  );
  if (view === "switch")
    return (
      <>
        {views}
        <section className="card stack">
          <h3>{tr("Your bank")}</h3>
          <BankPicker s={s} who="me" />
        </section>
      </>
    );
  return (
    <>
      {views}
      <section className="card stack">
        <BankHead s={s} />
        <div className="cardh">
          <h3>{tr("Your personal account")}</h3>
          {moneyStress(s) ? (
            <Pill k="bad">{tr("Money worries")}</Pill>
          ) : net < 0 ? (
            <Pill k="warn">{tr("Spending savings")}</Pill>
          ) : (
            <Pill k="good">{tr("Saving")}</Pill>
          )}
        </div>
        <div className="cashbig" style={{ color: s.savings < 0 ? "var(--bad)" : undefined }}>
          {fmt$(s.savings)}
        </div>
        <Chart
          h={130}
          series={[{ v: s.hist.savings.length ? s.hist.savings : [s.savings], c: "var(--violet)", name: tr("Your account"), area: true }]}
          fmt={(v) => fmtK(v)}
        />
        {e && (
          <div
            className="gitem"
            style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, borderColor: "var(--info)" }}
          >
            <div>
              <b>{tr("Next payslip · {{label}}", { label: pd.label })}</b>
              <div className="mute small">
                {tr(
                  "{{client}} pays {{v1}} gross a year: {{v2}} a month after social security and tax, on the 1st, for the month before{{v3}}.",
                  {
                    client: e.client,
                    v1: fmt$(e.salary * 12),
                    v2: fmt$(netPay(e.salary, s)),
                    v3: e.since > s.day - 31 ? tr(" (your first one is pro rata)") : "",
                  },
                )}
                {pitNote(homeCc(s)) && (
                  <>
                    {" "}
                    <span className="tiny">{pitNote(homeCc(s))}</span>
                  </>
                )}
              </div>
            </div>
            <div style={{ textAlign: "right" }}>
              <b className="num">{fmt$(e.accrued ?? 0)}</b>
              <div className="mute small">
                {tr("earned so far · in {{days}} day{{v1}}", { days: pd.days, v1: pd.days === 1 ? "" : "s" })}
              </div>
            </div>
          </div>
        )}
        {!s.company && s.receivables.filter((i) => !i.bad).length > 0 && (
          <div className="gitem stack" style={{ gap: 3 }}>
            <div className="row between">
              <b>{tr("Clients owe you")}</b>
              <b className="num">{fmt$(s.receivables.filter((i) => !i.bad).reduce((x, i) => x + i.amt, 0))}</b>
            </div>
            {s.receivables
              .filter((i) => !i.bad)
              .slice(0, 4)
              .map((i, k) => (
                <div key={k} className="row between small">
                  <span className="mute">{i.client}</span>
                  <span className="num">
                    {fmt$(i.amt)} ·{" "}
                    {i.due > s.day ? (
                      `due ${shortDate(s, i.due)}`
                    ) : (
                      <span className="warn">{tr("{{v0}} days late", { v0: s.day - i.due })}</span>
                    )}
                  </span>
                </div>
              ))}
            <div className="dim tiny">{tr("Paid into this account when they pay.")}</div>
          </div>
        )}
        <div className="stack" style={{ gap: 4 }}>
          {(
            [
              [s.company ? tr("Pay from your business") : "", s.company ? me.salary : 0],
              [
                s.employment
                  ? tr("Salary from {{client}} (net; {{v1}} gross a year)", {
                      client: s.employment.client,
                      v1: fmt$(s.employment.salary * 12),
                    })
                  : tr("Salary"),
                s.employment ? netPay(s.employment.salary, s) : 0,
              ],
              [cur.parents ? tr("Chipping in at home, phone, going out") : tr("Food, phone, clothes, going out"), -dailyLiving(s)],
              [cur.share ? tr("Electricity, water, gas (your share)") : tr("Electricity, water, gas"), -utilities(s)],
              [s.home.own ? ownerCosts : cur.parents ? tr("Rent (none)") : tr("Rent"), -housingCost(s)],
              [car ? tr("Car running costs") : tr("Metro pass"), -carCost(s)],
            ] as [string, number][]
          )
            .filter((x) => x[1] || x[0] === tr("Rent (none)"))
            .map(([l, v]) => (
              <div key={l} className="row between small">
                <span className="mute">{l}</span>
                <span className="num">{sg(v)}</span>
              </div>
            ))}
          {!s.company &&
            s.products
              .filter((p) => p.stage !== "dev")
              .map((p) => (
                <div key={p.id} className="row between small">
                  <span className="mute">{tr("{{name}}: income less hosting", { name: p.name })}</span>
                  <span className="num">{sg(Math.round(p.mrr - hostingOf(p, s)))}</span>
                </div>
              ))}
          {lets(s).map((p) => {
            const m = propMonth(s, p);
            return (
              <div key={p.id} className="row between small">
                <span className="mute">
                  {title(tx(label(p)))}
                  {p.tenant ? tr(" (let)") : isLet(p) ? tr(" (looking for a tenant)") : tr(" (empty)")}
                </span>
                <span className="num">{sg(m.net)}</span>
              </div>
            );
          })}
          <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 6 }}>
            <b>{tr("Every month")}</b>
            <b className={"num " + (net >= 0 ? "good" : "bad")}>{sg(net + lets(s).reduce((a, p) => a + propMonth(s, p).net, 0))}</b>
          </div>
        </div>
        {s.company && (
          <>
            <div className="row">
              <label className="field" style={{ flex: 1 }}>
                <span className="lbl">{tr("Pay yourself from the business (€/month)")}</span>
                <input type="number" min={0} step={50} value={pay} onChange={(x) => setPay(x.target.value)} />
              </label>
              <button className="btn" style={{ alignSelf: "flex-end" }} onClick={() => dispatch({ t: "mySalary", v: +pay || 0 })}>
                {tr("Set")}
              </button>
            </div>
            <div className="row">
              <label className="field" style={{ flex: 1 }}>
                <span className="lbl">{tr("Move money · {{name}} has {{v1}}", { name: s.company.name, v1: fmt$(s.cash) })}</span>
                <input type="number" min={0} step={100} value={move} onChange={(x) => setMove(x.target.value)} />
              </label>
              <button
                className="btn"
                style={{ alignSelf: "flex-end" }}
                disabled={s.savings < 1 || !(+move > 0)}
                onClick={() => dispatch({ t: "invest", amt: Math.min(+move, Math.floor(s.savings)) })}
              >
                {tr("To the company →")}
              </button>
            </div>
          </>
        )}
        <p className="mute small">
          {tr(
            "{{v0}} Too little and you burn savings, then worry about money (output and learning −10%). Comfort at home and a car you like lift your morale.",
            {
              v0: s.company
                ? tr("Your pay is a business cost.")
                : tr(
                    "No business yet, so no business account: clients and employers pay you here, and work costs (equipment, hosting) come out of here too.",
                  ),
            },
          )}
        </p>
      </section>
      <BankProducts s={s} />
      <AccountsCard s={s} />
      <OtherLenders s={s} />
      <Statement s={s} />
    </>
  );
}

/* ---------------- homes: your portfolio + the market ---------------- */
export function Homes({ s }: { s: GameState }) {
  const mine = lets(s);
  return (
    <>
      <div className="row between">
        <h2 style={{ margin: 0 }}>{tr("Your homes")}</h2>
        <span className="small mute">
          {s.home.own || mine.length ? tr("equity {{v0}}", { v0: fmt$(homeEquity(s) + propEquity(s)) }) : tr("You don't own a home yet")}
        </span>
      </div>
      <div className="lfgrid">
        <MyHome s={s} />
        {mine.map((p) => (
          <PropCard key={p.id} s={s} p={p} />
        ))}
      </div>
      <Market s={s} />
      <AgentDesk s={s} kind="home" />
      <PropArchive s={s} kinds={["home", "rental"]} />
    </>
  );
}
function Equity({ value, owed, paid }: { value: number; owed: number; paid?: number }) {
  const eq = Math.max(0, value - owed);
  return (
    <div className="stack" style={{ gap: 3 }}>
      <div className="lfeq">
        <i style={{ width: `${(eq / Math.max(1, value)) * 100}%` }} />
      </div>
      <div className="row between tiny">
        <span>
          <b className="num good">{fmtK(eq)}</b> <span className="mute">{tr("yours")}</span>
          {owed > 0 && (
            <>
              {" "}
              · <b className="num">{fmtK(owed)}</b> <span className="mute">{tr("owed")}</span>
            </>
          )}
        </span>
        <span className="mute">
          {tr("worth")}{" "}
          <b className="num" style={{ color: "var(--ink)" }}>
            {fmt$(value)}
          </b>
          {paid ? (
            <>
              {" "}
              · {value >= paid ? <span className="good">+{fmtK(value - paid)}</span> : <span className="bad">−{fmtK(paid - value)}</span>}{" "}
              {tr("since you bought")}
            </>
          ) : null}
        </span>
      </div>
    </div>
  );
}
function MyHome({ s }: { s: GameState }) {
  const [more, setMore] = useState(false);
  const cur = HOMES.find((h) => h.id === s.home.id)!,
    L = s.home.loan;
  const buyNow = !s.home.own && cur.buy ? mortgageFor(s, s.home.id, 30, 0.2, s.home.f ?? 1) : null;
  return (
    <article className="lfcard you">
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <Art type={s.home.id} cond={s.home.cond} m2={s.home.m2} seed={(s.home.area ?? "") + s.home.id} />
        <div className="stack" style={{ gap: 2, flex: 1 }}>
          <div className="row between">
            <Pill k="acc">{tr("You live here")}</Pill>
            <Pill k={lifeMorale(s) >= 0 ? "good" : "warn"}>
              {tr("morale")} {lifeMorale(s) >= 0 ? "+" : ""}
              {lifeMorale(s)}
            </Pill>
          </div>
          <b>{s.home.area ? title(listingLabel({ type: s.home.id, area: s.home.area, m2: s.home.m2 })) : tx(cur.l)}</b>
          <span className="small mute">
            {place(homeCity(s))}
            {tr(", {{v1}}{{v2}} · since {{v3}} {{v4}}", {
              v1: CNAME[cityById(homeCity(s)).cc] ?? "",
              v2: s.home.cond != null ? ` · ${tx(condLabel(s.home.cond))}` : "",
              v3: shortDate(s, s.home.since),
              v4: year(s, s.home.since),
            })}
          </span>
        </div>
      </div>
      {s.home.id !== "parents" && (
        <OsmMap
          city={homeCity(s)}
          seed={`${s.home.id}:${s.home.area ?? ""}:${s.home.m2 ?? ""}`}
          area={s.home.area}
          kind="home"
          osmId={s.home.osmId}
          compact
        />
      )}
      {s.home.own ? (
        <Equity value={s.home.value} owed={L?.bal ?? 0} />
      ) : (
        <div className="row between small">
          <span className="mute">{cur.parents ? tr("Free, with conditions") : tr("Rent")}</span>
          <b className="num">{cur.parents ? "—" : `${fmt$(homeRent(s))}/mo`}</b>
        </div>
      )}
      <div className="row between small">
        <span className="mute">{tr("Costs you each month")}</span>
        <b className="num">{fmt$(housingCost(s))}</b>
      </div>
      {L && (
        <div className="lfbox stack" style={{ gap: 5 }}>
          <div className="row between small">
            <b>{tr("Mortgage")}</b>
            <span className="num">
              {tr("{{v0}}/mo · {{v1}}% · {{left}} payments left", { v0: fmt$(L.pay), v1: (L.rate * 100).toFixed(1), left: L.left })}
            </span>
          </div>
          <div className="bar">
            <i style={{ width: `${(1 - L.left / L.months) * 100}%`, background: "var(--good)" }} />
          </div>
          {myMortgages(s).find((x) => x.id === "home") && <MortgagePay s={s} m={myMortgages(s).find((x) => x.id === "home")!} />}
        </div>
      )}
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {buyNow && (
          <button
            className="btn sm"
            disabled={!buyNow.ok || s.savings < buyNow.upfront}
            title={buyNow.why || tr("20% down + ≈10% taxes and notary; {{v0}}/mo over 30 years", { v0: fmt$(buyNow.pay) })}
            onClick={() => dispatch({ t: "moveHome", id: s.home.id, buy: true, years: 30, down: 0.2 })}
          >
            {tr("Buy this place · {{v0}} upfront", { v0: fmtK(buyNow.upfront) })}
          </button>
        )}
        {!cur.parents && !s.home.own && (
          <button className="btn sm ghost" onClick={() => dispatch({ t: "moveHome", id: "parents", buy: false })}>
            {tr("Move back to your parents' in {{town}}", { town: tx(cityById(s.hometown ?? HOME_CITY).l) })}
          </button>
        )}
        {/* an owner can go back to their parents too: sell the home, let it, or keep it empty */}
        {s.home.own && !cur.parents && (
          <>
            <span className="tiny mute">
              {tr("Moving back to your parents' in {{town}}: sell this home, let it, or keep it empty and keep paying its costs.", {
                town: tx(cityById(s.hometown ?? HOME_CITY).l),
              })}
            </span>
            <button
              className="btn sm ghost"
              title={tr("Sold at its value less about 3% agency and notary costs; the mortgage is repaid from it")}
              onClick={() => dispatch({ t: "moveHome", id: "parents", buy: false })}
            >
              {tr("Sell it and move back")}
            </button>
            <button
              className="btn sm ghost"
              title={tr("Your home goes to Properties and looks for a tenant; the rent pays its mortgage")}
              onClick={() => dispatch({ t: "moveHome", id: "parents", buy: false, keep: true })}
            >
              {tr("Let it and move back")}
            </button>
            <button
              className="btn sm ghost"
              title={tr("Your home goes to Properties, empty: you keep paying its mortgage, community fees and property tax")}
              onClick={() => dispatch({ t: "moveHome", id: "parents", buy: false, keep: true, empty: true })}
            >
              {tr("Keep it empty and move back")}
            </button>
          </>
        )}
        {s.home.own && (
          <span className="tiny mute">
            {tr("Or move somewhere else (rent or buy below): you'll choose to keep it and let it, or sell.")}
          </span>
        )}
        {s.home.own && (
          <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => setMore(!more)}>
            {more ? tr("Less") : tr("Value and history")}
          </button>
        )}
      </div>
      {more && (
        <>
          <ValueBox val={homeValue(s, { ...s.home, type: s.home.id })} />
          <PropHistory s={s} id={`h:${s.home.id}:${s.home.since}`} />
        </>
      )}
    </article>
  );
}
function PropCard({ s, p }: { s: GameState; p: Property }) {
  const [armed, setArmed] = useState(""),
    [more, setMore] = useState(false),
    [repay, setRepay] = useState(false),
    [endArmed, setEndArmed] = useState(false);
  const m = propMonth(s, p),
    t = p.tenant,
    letOn = isLet(p);
  const status: [string, string] = t?.arrears
    ? ["bad", tr("Tenant not paying · {{arrears}} months to eviction", { arrears: t.arrears })]
    : t?.out != null
      ? ["warn", tr("Tenant leaves {{v0}}", { v0: shortDate(s, t.out) })]
      : t
        ? ["good", tr("Let · {{v0}}/mo", { v0: fmt$(t.rent) })]
        : letOn
          ? ["info", tr("Looking for a tenant · {{v0}} days", { v0: s.day - p.vacantSince })]
          : ["", tr("Empty")];
  const sale = Math.round(p.value * 0.97 - (p.loan?.bal ?? 0)),
    mkt = Math.round((rentOf(s, p.type) * (p.fr ?? 1)) / 5) * 5;
  return (
    <article className="lfcard">
      <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
        <Art type={p.type} cond={p.cond} m2={p.m2} seed={p.id} />
        <div className="stack" style={{ gap: 2, flex: 1 }}>
          <div className="row between">
            <Pill k={status[0]}>{status[1]}</Pill>
            {p.noRenew && t && <Pill k="warn">{tr("not renewing")}</Pill>}
          </div>
          <b>{title(tx(label(p)))}</b>
          <span className="small mute">
            {place(p.city)}
            {tr(" · bought {{v1}} {{v2}} for {{v3}}", { v1: shortDate(s, p.since), v2: year(s, p.since), v3: fmtK(p.paid) })}
          </span>
        </div>
      </div>
      <OsmMap city={p.city ?? HOME_CITY} seed={`${p.type}:${p.area}:${p.m2 ?? ""}`} area={p.area} kind="home" osmId={p.osmId} compact />
      <Equity value={p.value} owed={p.loan?.bal ?? 0} paid={p.paid} />
      <div className="lfbox stack" style={{ gap: 3 }}>
        <div className="row between small">
          <span className="mute">{t ? tr("Rent") : tr("Rent if let (market)")}</span>
          <span className="num">{t ? fmt$(m.rent) : `≈ ${fmt$(mkt)}`}</span>
        </div>
        <div className="row between small">
          <span className="mute">{tr(rulesOf(p).costsLabel)}</span>
          <span className="num">−{fmt$(m.costs)}</span>
        </div>
        {m.pay > 0 && (
          <div className="row between small">
            <span className="mute">{tr("Mortgage ({{left}} payments left)", { left: p.loan!.left })}</span>
            <span className="num">−{fmt$(m.pay)}</span>
          </div>
        )}
        {m.tax > 0 && (
          <div className="row between small">
            <span className="mute">{tr("Tax on the rent")}</span>
            <span className="num">−{fmt$(m.tax)}</span>
          </div>
        )}
        <div className="row between small" style={{ borderTop: "1px solid var(--line)", paddingTop: 3 }}>
          <b>{tr("Each month")}</b>
          <b className={"num " + (m.net >= 0 ? "good" : "bad")}>{sg(m.net) || "€0"}</b>
        </div>
        {t && (
          <span className="tiny mute">
            {tr("Lease until {{v0}} {{v1}} · tenant since {{v2}}", {
              v0: shortDate(s, t.until),
              v1: year(s, t.until),
              v2: shortDate(s, t.since),
            })}
          </span>
        )}
      </div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        {(!letOn || p.noRenew) && (
          <button
            className="btn sm primary"
            onClick={() => dispatch({ t: "letProp", id: p.id })}
            title={tr("Market rent ≈ {{v0}}/mo, {{v1}}% gross yield", { v0: fmt$(mkt), v1: (((mkt * 12) / p.value) * 100).toFixed(1) })}
          >
            {p.noRenew ? tr("Renew the lease after all") : tr("Let it")}
          </button>
        )}
        {letOn && !p.noRenew && (
          <button
            className="btn sm"
            onClick={() => dispatch({ t: "stopLetting", id: p.id })}
            title={t ? tr("The tenant stays until the lease ends (Spanish law); it isn't renewed") : tr("Take it off the rental market")}
          >
            {tr("Stop letting")}
          </button>
        )}
        <button
          className="btn sm"
          disabled={!!t || s.movedDay === s.day}
          title={
            t
              ? tr("There's a tenant: stop letting and move in once they've left")
              : s.movedDay === s.day
                ? tr("You moved today. Give it a day before moving again.")
                : tr("Move in: your current home joins your properties (or your lease ends). The movers cost {{v}}.", {
                    v: fmt$(moversCost(s)),
                  })
          }
          onClick={() => dispatch({ t: "moveIntoProp", id: p.id })}
        >
          {tr("Move in · {{v}}", { v: fmt$(moversCost(s)) })}
        </button>
        {t && t.out == null && (
          <button
            className={"btn sm" + (endArmed ? " primary" : " ghost")}
            disabled={s.savings < buyoutCost(s, p)}
            title={tr("Agree with the tenant to leave within 30 days: one month's rent per year left on the lease, at least two")}
            onClick={() => {
              if (endArmed) {
                dispatch({ t: "endLeaseEarly", id: p.id });
                setEndArmed(false);
              } else setEndArmed(true);
            }}
          >
            {endArmed
              ? tr("Confirm: pay {{v0}} to end the lease", { v0: fmt$(buyoutCost(s, p)) })
              : tr("Offer to end the lease · {{v0}}", { v0: fmtK(buyoutCost(s, p)) })}
          </button>
        )}
        {p.loan && (
          <button className="btn sm ghost" aria-expanded={repay} onClick={() => setRepay((x) => !x)}>
            {tr("Repay early")}
          </button>
        )}
        <button
          className={"btn sm" + (armed ? " primary" : " ghost")}
          onClick={() => {
            if (armed) {
              dispatch({ t: "sellLet", id: p.id });
              setArmed("");
            } else setArmed("y");
          }}
        >
          {armed ? tr("Confirm: sell · ≈ {{v0}} to you", { v0: fmtK(sale) }) : tr("Sell")}
        </button>
        <button className="btn sm ghost" style={{ marginLeft: "auto" }} onClick={() => setMore(!more)}>
          {more ? tr("Less") : tr("Value and history")}
        </button>
      </div>
      {t && (
        <span className="tiny mute">
          {t.out != null
            ? tr("Moving out on {{v0}} {{v1}}: then you can move in.", { v0: shortDate(s, t.out), v1: year(s, t.out) })
            : tr(
                "To move in, the tenant has to leave first: at the end of the lease ({{v0}} {{v1}}), or earlier if you agree it with them.",
                {
                  v0: shortDate(s, t.until),
                  v1: year(s, t.until),
                },
              )}
        </span>
      )}
      {repay && p.loan && myMortgages(s).find((x) => x.id === p.id) && <MortgagePay s={s} m={myMortgages(s).find((x) => x.id === p.id)!} />}
      {more && (
        <>
          <ValueBox val={homeValue(s, p, p.tenant)} paid={p.paid || undefined} />
          <PropHistory s={s} id={"p:" + p.id} />
        </>
      )}
    </article>
  );
}

/** The market: homes to rent and for sale, in your city and your office cities. Financing only shows when buying. */
/** [#96] the rules for foreign buyers on a listing: can't buy, needs a permit, or a surcharge */
export function BuyNote({ s, city, type, price }: { s: GameState; city: string; type: string; price: number }) {
  const live = buyCheck(s, city, type, true),
    inv = buyCheck(s, city, type, false);
  const c = live.ban && inv.ban ? live : live.ban ? inv : live;
  if (c.ban) return <Pill k="bad">{tr("Not for foreign buyers: {{why}}", { why: c.ban })}</Pill>;
  if (c.permit)
    return (
      <Pill k="warn">
        {c.pending ? tr("Permit to buy: waiting") : tr("Needs a permit to buy: {{name}}", { name: tr(c.permit.permit!.name) })}
      </Pill>
    );
  if (c.tax)
    return (
      <Pill k="warn">{tr("+{{p}}% foreign buyer tax ({{v}})", { p: Math.round(c.tax * 100), v: fmt$(Math.round(price * c.tax)) })}</Pill>
    );
  return null;
}
/** [#105] why a listing's buttons are disabled: permits (with a link to the country), money, the bank */
function WhyNot({
  s,
  l,
  m,
  inv,
  short,
  saleNet,
}: {
  s: GameState;
  l: { city: string; type: string; sale?: boolean };
  m: { ok: boolean; why?: string; upfront: number } | null;
  inv: { ok: boolean; why?: string; upfront: number } | null;
  short: boolean;
  saleNet: number;
}) {
  const cc = cityById(l.city).cc,
    live = moveBlock(s, cc),
    buyLive = l.sale ? buyBlock(s, l.city, l.type, true) : "",
    buyInv = l.sale ? buyBlock(s, l.city, l.type, false) : "";
  const permit = [...new Set([live, buyLive, buyInv].filter(Boolean))];
  const money: string[] = [];
  if (l.sale && m) {
    if (!m.ok && m.why) money.push(tr("To live in: {{why}}", { why: m.why }));
    else if (short) money.push(tr("To live in: you're {{v}} short of the upfront payment", { v: fmtK(m.upfront - s.savings - saleNet) }));
  }
  if (l.sale && inv) {
    if (!inv.ok && inv.why) money.push(tr("As an investment: {{why}}", { why: inv.why }));
    else if (s.savings < inv.upfront) money.push(tr("As an investment: you need {{v}} upfront", { v: fmt$(inv.upfront) }));
  }
  if (!permit.length && !money.length) return null;
  return (
    <div className="stack tiny" style={{ gap: 2, margin: "0 0 6px" }}>
      {permit.map((t) => (
        <span key={t} className="warn">
          {t}{" "}
          <button className="linkbtn" onClick={() => openDeep("countries", { countries: "profile", country: cc })}>
            {tr("Countries → {{country}}", { country: tr(CNAME[cc] ?? cc) })}
          </button>
        </span>
      ))}
      {money.map((t) => (
        <span key={t} className="mute">
          {t}
        </span>
      ))}
    </div>
  );
}
export function Market({ s }: { s: GameState }) {
  const [mode, setMode] = useState<"sale" | "rent">("sale"),
    [pl, setPl] = useState<Place>({}),
    [mv, setMv] = useState<MarketView>("all");
  const [years, setYears] = useState(30),
    [down, setDown] = useState(20);
  const [ask, setAsk] = useState<{ lid: string; buy: boolean } | null>(null);
  const own = s.home.own,
    curName = (HOMES.find((x) => x.id === s.home.id)?.l.split(",")[0] ?? "home").toLowerCase();
  const saleNet = own ? Math.max(0, Math.round(s.home.value * 0.97 - (s.home.loan?.bal ?? 0))) : 0,
    letRent = own ? Math.round((rentOf(s, s.home.id) * (s.home.fr ?? 1)) / 5) * 5 : 0;
  const mk = s.homeMarket ?? [],
    cities = homeCities(s);
  const rentOfL = (l: (typeof mk)[number]) => Math.round((rentOf(s, l.type) * l.fr) / 5) * 5;
  const all0 = mk
    .filter((l) => (mode === "sale") === l.sale && inPlace(pl, l.city))
    .map((l) => ({
      l,
      m: l.sale ? mortgageFor(s, l.type, years, down / 100, l.f) : null,
      inv: l.sale ? letLoanFor(s, l.type, Math.min(30, years), Math.max(0.3, down / 100), l.f, l.fr, l.city) : null,
      rent: rentOfL(l),
    }));
  const all = sortView(all0, mv, {
    hot: (x) => x.l.hot ?? 0,
    value: (x) => (x.m?.price ?? x.rent) / Math.max(1, x.l.m2 * (x.l.sale ? cityPriceF(x.l.city) : cityRentF(x.l.city))),
    yld: (x) => x.inv?.gross ?? 0,
    price: (x) => x.m?.price ?? x.rent,
    size: (x) => x.l.m2 ?? 0,
    since: (x) => x.l.since ?? 0,
    ends: (x) => x.l.expires,
  });
  const hotN = all0.filter((x) => x.l.hot).length;
  const pick = (p: Place) => {
    setPl(p);
    const c = p.city ?? (p.cc ? citiesIn(p.cc)[0]?.id : undefined);
    if (c && !cities.includes(c)) dispatch({ t: "lookHomes", city: c });
  };
  const count = (p: Place) => mk.filter((l) => (mode === "sale") === l.sale && inPlace(p, l.city)).length;
  return (
    <section className="card stack">
      <div className="row between" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 style={{ margin: 0 }}>{tr("The market")}</h3>
        <div className="row" style={{ gap: 8 }}>
          <div className="seg" role="group" aria-label={tr("Buy or rent")}>
            <button aria-pressed={mode === "sale"} onClick={() => setMode("sale")}>
              {tr("For sale ({{length}})", { length: mk.filter((l) => l.sale && inPlace(pl, l.city)).length })}
            </button>
            <button aria-pressed={mode === "rent"} onClick={() => setMode("rent")}>
              {tr("To rent ({{length}})", { length: mk.filter((l) => !l.sale && inPlace(pl, l.city)).length })}
            </button>
          </div>
          <PlacePicker value={pl} onChange={pick} count={count} />
        </div>
      </div>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <MarketViews
          cur={mv}
          set={setMv}
          hot={hotN}
          only={mode === "sale" ? undefined : ["all", "hot", "value", "cheap", "big", "new", "ends"]}
        />
        <span className="tiny dim">
          {tr("Your markets: {{cities}}. Pick any city in the world to see its homes.", {
            cities: cities.map((c) => tx(cityById(c).l)).join(", "),
          })}
        </span>
      </div>
      {mode === "sale" && (
        <div className="lfbox row" style={{ gap: 18, flexWrap: "wrap" }}>
          <label className="row small" style={{ gap: 8 }}>
            <span className="mute">{tr("Down payment")}</span>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={down}
              onChange={(e) => setDown(+e.target.value)}
              style={{ width: 160 }}
              aria-label={tr("Down payment percent")}
            />
            <b className="num">{down}%</b>
          </label>
          <div className="row small" style={{ gap: 8, ...(down >= 100 ? { opacity: 0.4, pointerEvents: "none" } : {}) }}>
            <span className="mute">{tr("Term")}</span>
            <div className="seg" role="group" aria-label={tr("Mortgage term")}>
              {TERMS.map((y) => (
                <button key={y} aria-pressed={years === y} onClick={() => setYears(y)}>
                  {y}y
                </button>
              ))}
            </div>
          </div>
          <span className="tiny mute" style={{ flexBasis: "100%" }}>
            {tr(
              "To live in, banks lend up to 80%; as an investment (to let or keep), up to 70% at +0.3%, so at least 30% down. Plus ≈10% taxes and notary. All your mortgages must stay under 35% of income (70% of rents counted).",
            )}
          </span>
        </div>
      )}
      {!all.length && <p className="mute small">{tr("Nothing right now. New listings come every week.")}</p>}
      <div className="lfgrid lfmarket">
        {all.map(({ l, m, inv, rent }) => {
          const h = HOMES.find((x) => x.id === l.type)!,
            off = s.offices.find((o) => o.city === l.city),
            mor = h.mor + Math.round((l.cond - 60) / 20);
          const short = m ? s.savings + saleNet < m.upfront : false;
          return (
            <article key={l.id} className="lfcard">
              <div className="row" style={{ gap: 12, alignItems: "flex-start" }}>
                <Art type={l.type} small cond={l.cond} m2={l.m2} seed={l.id} />
                <div className="stack" style={{ gap: 2, flex: 1 }}>
                  <b>
                    {title(listingLabel(l))}
                    {l.via ? (
                      <>
                        {" "}
                        <Pill k="info">{tr("via {{name}}", { name: agencyById(l.via, cityById(l.city).cc, year(s))?.name ?? "" })}</Pill>
                      </>
                    ) : null}
                    {l.hot ? (
                      <>
                        {" "}
                        <Pill k="warn">
                          {tr("🔥 {{v0}}% under market · {{v1}}d left", {
                            v0: Math.round(l.hot * 100),
                            v1: Math.max(1, l.expires - s.day),
                          })}
                        </Pill>
                      </>
                    ) : null}
                  </b>
                  <span className="small mute">
                    {place(l.city)} · <Pill k={l.cond >= 75 ? "good" : l.cond < 50 ? "warn" : ""}>{tx(condLabel(l.cond))}</Pill>{" "}
                    {tr("· morale {{v0}}{{mor}} if you live there", { v0: mor >= 0 ? "+" : "", mor })}
                  </span>
                  {s.offices.length > 0 && (
                    <span className={"tiny " + (off ? "good" : "warn")}>
                      {off
                        ? tr("{{name}} is here: on-site or hybrid", { name: officeName(off) })
                        : tr("No office of yours here: you'd work remote")}
                    </span>
                  )}
                </div>
              </div>
              {(() => {
                const base = l.sale
                    ? priceOf(s, l.type) * (l.m2 / (h.m2 || 1)) * cityPriceF(l.city)
                    : rentOf(s, l.type) * (l.m2 / (h.m2 || 1)) * cityRentF(l.city),
                  cur = l.sale ? (m?.price ?? 0) : rent,
                  r = cur / Math.max(1, base);
                return (
                  <StatBars
                    compact
                    stats={[
                      {
                        l: l.sale ? tr("Price") : tr("Rent"),
                        v: scale(r, 0.6, 1.6),
                        txt: (() => {
                          const k = Math.round((r - 1) * 100);
                          return tr("{{p}} vs city", { p: k === 0 ? "±0%" : `${k < 0 ? "−" : "+"}${Math.abs(k)}%` });
                        })(),
                        good: false,
                        tip: tr("Against the city average for this size (neighbourhood and condition explain the rest)"),
                      },
                      {
                        l: tr("Morale"),
                        v: scale(mor, -4, 8),
                        txt: `${mor >= 0 ? "+" : ""}${mor}`,
                        good: true,
                        tip: tr("What living there does to your morale"),
                      },
                      { l: tr("Condition"), v: l.cond / 100, txt: tx(condLabel(l.cond)), good: true },
                      { l: tr("Size"), v: scale(l.m2, 30, 200), txt: `${l.m2} m²`, good: true },
                    ]}
                  />
                );
              })()}
              <OsmMap city={l.city} seed={`${l.type}:${l.area}:${l.m2}:${l.cond}`} area={l.area} kind="home" osmId={l.osmId} compact />
              {m && inv ? (
                <div className="lfbox stack" style={{ gap: 3 }}>
                  <div className="row between">
                    <b className="num" style={{ fontSize: 18 }}>
                      {fmt$(m.price)}
                    </b>
                    <span className="tiny mute">{l.m2 ? `${fmt$(Math.round(m.price / l.m2))}/m²` : ""}</span>
                  </div>
                  <BuyNote s={s} city={l.city} type={l.type} price={m.price} />
                  <div className="row between small">
                    <span className="mute">
                      {tr("To live in: {{v0}}", {
                        v0: m.loan
                          ? tr("{{v0}}/mo × {{years}}y at {{v2}}%", { v0: fmt$(m.pay), years, v2: (m.rate * 100).toFixed(1) })
                          : tr("in cash"),
                      })}
                    </span>
                    <span className="num">{tr("{{v0}} upfront", { v0: fmtK(m.upfront) })}</span>
                  </div>
                  <div className="row between small">
                    <span className="mute">
                      {tr("As an investment: {{v0}}", {
                        v0: inv.loan ? tr("{{v0}}/mo at {{v1}}%", { v0: fmt$(inv.pay), v1: (inv.rate * 100).toFixed(1) }) : tr("in cash"),
                      })}
                    </span>
                    <span className="num">{tr("{{v0}} upfront", { v0: fmtK(inv.upfront) })}</span>
                  </div>
                  <div className="row between small">
                    <span className="mute">
                      {tr("If let: ≈ {{v0}}/mo · {{v1}}% gross yield", { v0: fmt$(inv.rent), v1: (inv.gross * 100).toFixed(1) })}
                    </span>
                    <span className={"num " + (inv.cash >= 0 ? "good" : "bad")} title={tr("Rent − costs − mortgage, before tax")}>
                      {sg(inv.cash)}/mo
                    </span>
                  </div>
                </div>
              ) : (
                <div className="lfbox row between">
                  <span>
                    {tr("Rent")} <b className="num">{fmt$(rent)}</b>
                    {tr("/mo")}
                  </span>
                  <span className="tiny mute">{tr("agency fee one month · listed until {{v0}}", { v0: shortDate(s, l.expires) })}</span>
                </div>
              )}
              <WhyNot s={s} l={l} m={m} inv={inv} short={short} saleNet={saleNet} />
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                {!l.sale ? (
                  <button
                    className="btn sm primary"
                    disabled={!!moveBlock(s, cityById(l.city).cc)}
                    title={moveBlock(s, cityById(l.city).cc) || undefined}
                    onClick={() =>
                      own ? setAsk({ lid: l.id, buy: false }) : dispatch({ t: "moveHome", id: l.type, buy: false, lid: l.id })
                    }
                  >
                    {tr("Rent it and move in")}
                  </button>
                ) : (
                  m &&
                  inv && (
                    <>
                      <button
                        className="btn sm primary"
                        disabled={!m.ok || short || !!(moveBlock(s, cityById(l.city).cc) || buyBlock(s, l.city, l.type, true))}
                        title={
                          moveBlock(s, cityById(l.city).cc) ||
                          buyBlock(s, l.city, l.type, true) ||
                          m.why ||
                          (short ? tr("{{v0}} short", { v0: fmtK(m.upfront - s.savings - saleNet) }) : undefined)
                        }
                        onClick={() =>
                          own
                            ? setAsk({ lid: l.id, buy: true })
                            : dispatch({ t: "moveHome", id: l.type, buy: true, years, down: down / 100, lid: l.id })
                        }
                      >
                        {tr("Buy and move in")}
                      </button>
                      <button
                        className="btn sm"
                        disabled={!inv.ok || s.savings < inv.upfront || !!buyBlock(s, l.city, l.type, false)}
                        title={
                          buyBlock(s, l.city, l.type, false) ||
                          inv.why ||
                          (s.savings < inv.upfront
                            ? tr("You need {{v0}}", { v0: fmt$(inv.upfront) })
                            : tr("It joins your homes, empty: let it, move in later, or keep it"))
                        }
                        onClick={() =>
                          dispatch({
                            t: "buyToLet",
                            type: l.type,
                            years: Math.min(30, years),
                            down: Math.max(0.3, down / 100),
                            lid: l.id,
                            use: "empty",
                          })
                        }
                      >
                        {tr("Buy as an investment")}
                      </button>
                      {!m.ok && <span className="tiny warn">{tr("Income too low for the bank")}</span>}
                    </>
                  )
                )}
              </div>
              {ask?.lid === l.id &&
                (() => {
                  const mm = ask.buy ? mortgageFor(s, l.type, years, down / 100, l.f) : null,
                    k = mm ? keepTest(s, mm.pay) : { ok: true, why: "" };
                  const cost = mm ? mm.upfront : rent + Math.round(400 * Math.pow(1.025, year(s) - 1998));
                  const keepOk = k.ok && s.savings >= cost,
                    sellOk = s.savings + saleNet >= cost;
                  const go = (keep: boolean) => {
                    dispatch({ t: "moveHome", id: l.type, buy: ask.buy, years, down: down / 100, keep, lid: l.id });
                    setAsk(null);
                  };
                  return (
                    <div className="alert tip">
                      <div>
                        <b>{tr("And your {{curName}}?", { curName })}</b>
                        <p>
                          {tr("You own it{{v0}}.", {
                            v0: s.home.loan ? tr(", with {{v0}} left on the mortgage", { v0: fmtK(s.home.loan.bal) }) : "",
                          })}
                        </p>
                        <div className="row" style={{ gap: 6, marginTop: 6, flexWrap: "wrap" }}>
                          <button className="btn sm primary" disabled={!keepOk} title={!k.ok ? k.why : undefined} onClick={() => go(true)}>
                            {tr("Keep it and let it · ≈{{v0}}/mo", { v0: fmt$(letRent) })}
                          </button>
                          <button className="btn sm" disabled={!sellOk} onClick={() => go(false)}>
                            {tr("Sell it · {{v0}}", { v0: fmtK(saleNet) })}
                          </button>
                          <button className="btn sm ghost" onClick={() => setAsk(null)}>
                            {tr("Cancel")}
                          </button>
                        </div>
                        {!keepOk && (
                          <p className="tiny warn">
                            {!k.ok
                              ? k.why
                              : tr("To keep it you need {{v0}} in your account (you have {{v1}}).", {
                                  v0: fmt$(cost),
                                  v1: fmt$(s.savings),
                                })}
                          </p>
                        )}
                      </div>
                    </div>
                  );
                })()}
            </article>
          );
        })}
      </div>
      <p className="dim tiny">
        {tr(
          "New listings every week, in your city and where you have offices. Price = market price per m² × size × neighbourhood × condition × city, following the real market since 1998 (the 2007 bubble, the crash, the recovery). Tenants arrive within weeks, stay about 3 years; ≈2% a year stop paying for months. Rent is taxed after the housing reduction (50% from 2003, 60% from 2007). Selling costs ≈3%, plus 19% tax on the gain.",
        )}
      </p>
    </section>
  );
}

/* ---------------- car ---------------- */
const Stat = ({ l, v }: { l: string; v: ReactNode }) => (
  <div className="stack" style={{ gap: 0 }}>
    <span className="tiny mute">{l}</span>
    <b className="num">{v}</b>
  </div>
);
function Car({ s }: { s: GameState }) {
  const car = s.car && carById(s.car.id);
  return (
    <>
      <section className="lfhero">
        {car ? (
          <CarPic c={car} size={96} />
        ) : (
          <div className="lfart" style={{ width: 96, height: 96, background: "linear-gradient(135deg, #7a3f3f, #7a3f3f55)" }}>
            <span style={{ fontSize: 48 }}>🚇</span>
          </div>
        )}
        <div className="stack" style={{ gap: 6, flex: 1 }}>
          <span className="eyebrow">{tr("Getting around")}</span>
          <b className="lfbig" style={{ fontSize: 28 }}>
            {car ? `${car.brand} ${tx(car.name)}` : tr("Metro pass")}
          </b>
          <div className="row" style={{ gap: 24 }}>
            {car ? (
              <>
                <Stat l={tr("Worth today")} v={fmt$(carValue(s))} />
                <Stat l={tr("Bought for")} v={fmt$(s.car!.price)} />
                <Stat l={tr("Running costs")} v={`${fmt$(carCost(s))}/mo`} />
                <Stat l={tr("Morale")} v={`+${car.mor}`} />
              </>
            ) : (
              <Stat l={tr("Costs")} v={`${fmt$(carCost(s))}/mo`} />
            )}
          </div>
        </div>
        {car && (
          <button className="btn" onClick={() => dispatch({ t: "sellCar" })}>
            {tr("Sell · {{v0}}", { v0: fmtK(carValue(s)) })}
          </button>
        )}
      </section>
      <section className="card stack">
        <h3>{tr("Showroom · {{v0}}", { v0: year(s) })}</h3>
        <div className="gear">
          {carsNow(s).map((c) => (
            <div key={c.id} className="gitem">
              <CarPic c={c} size={60} />
              <span className="brand2">
                {c.brand} · {c.from}
              </span>
              <b>
                {tx(c.name)}
                {c.ev ? " ⚡" : ""}
              </b>
              <StatBars
                compact
                stats={[
                  { l: tr("Price"), v: scale(c.price, 0, 130000), txt: fmt$(c.price), good: false },
                  { l: tr("Morale"), v: scale(c.mor, 0, 6), txt: `+${c.mor}`, good: true },
                  {
                    l: tr("Value in 3y"),
                    v: 0.85 ** 3,
                    txt: fmt$(Math.round(c.price * 0.85 ** 3)),
                    good: true,
                    tip: tr("Cars lose about 15% a year"),
                  },
                ]}
              />
              <button
                className="btn sm primary"
                disabled={s.car?.id === c.id || s.savings + carValue(s) < c.price}
                onClick={() => dispatch({ t: "buyCar", id: c.id })}
              >
                {s.car?.id === c.id ? tr("Yours") : tr("Buy · {{v0}}", { v0: fmt$(c.price) })}
              </button>
            </div>
          ))}
        </div>
        <p className="dim tiny">
          {tr(
            "Real models and their launch prices in Spain. Cars lose about 15% of their value a year; your old one is traded in. {{v0}}",
            { v0: year(s) < 2011 ? tr("Electric cars arrive in the 2010s.") : "" },
          )}
        </p>
      </section>
    </>
  );
}
