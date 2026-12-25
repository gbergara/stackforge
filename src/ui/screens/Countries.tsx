// [#78] Countries: everything the game knows about each country, for the year you're in and how it got there.
// Three views: one country's profile, up to four side by side, and every country in one sortable table.
// Amounts are in euros, with the local currency in brackets where it has its own.
import { useMemo, useState, type ReactNode } from "react";
import type { GameState } from "../../engine";
import { fmt$, year } from "../../engine/core";
import { locale, tr, tx } from "../../i18n/core";
import { countryFacts, countryRows, countrySeries, fxRate, localStr, money, type CountryRow } from "../../engine/countryInfo";
import { hqCountry } from "../../engine/ledger";
import { workPlace } from "../../engine/people";
import { residenceInfo } from "../../engine/residence";
import { buyCheck } from "../../engine/buyRules";
import { dispatch } from "../store";
import { flag } from "../../engine/data/people";
import { CITIES, cityById, homeCityOf } from "../../engine/data/offices";
import type { Continent } from "../../engine/data/atlas/parse";
import { Chart, Kpi, Pill, Tabs, useDeepTab } from "../kit";
import { shortDate } from "../../engine";
import { propRules } from "../../engine/data/propRules";
import { SortableTable } from "../SortableTable";
import { contLabels } from "../place";

const CONTS: Continent[] = [
  "Europe",
  "Middle East",
  "Asia",
  "Africa",
  "North America",
  "Central America & Caribbean",
  "South America",
  "Oceania",
];
/** comparison colours, always in this order (identity, never rank) */
const SER = ["var(--acc)", "var(--cyan)", "var(--violet)", "var(--good)"];
let dn: Intl.DisplayNames | null = null,
  dnLoc = "";
/** the country's name in the player's language (the browser's own region names), else its English name */
export function cname(cc: string, en: string) {
  try {
    const l = locale();
    if (dnLoc !== l) {
      dn = new Intl.DisplayNames([l], { type: "region" });
      dnLoc = l;
    }
    return dn!.of(cc) ?? en;
  } catch {
    return en;
  }
}
/** euros, with the local amount on a small line underneath */
function Mo({ cc, y, v }: { cc: string; y: number; v: number }) {
  const l = localStr(cc, y, v);
  return (
    <>
      {fmt$(v)}
      {l && <span className="atlas-loc">({l})</span>}
    </>
  );
}
/** [#78] a soft tint for the best and worst third of a column: green = better for you as an employer, red = worse.
 * The value is always printed too, so colour is never the only cue (WCAG 1.4.1); tints keep text at full contrast. */
export function tint(v: number, all: number[], lowGood = true): string | undefined {
  const xs = all.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (xs.length < 3 || xs[0] === xs[xs.length - 1]) return undefined;
  const r = xs.findIndex((x) => x >= v) / (xs.length - 1),
    good = lowGood ? r <= 1 / 3 : r >= 2 / 3,
    bad = lowGood ? r >= 2 / 3 : r <= 1 / 3;
  return good ? "t-good" : bad ? "t-bad" : undefined;
}
const cls = (...c: (string | undefined | false)[]) => c.filter(Boolean).join(" ");
function TintKey() {
  return (
    <p className="tiny mute row" style={{ gap: 12, margin: 0 }}>
      <span>
        <span className="t-good atlas-sw" /> {tr("better for you as an employer")}
      </span>
      <span>
        <span className="t-bad atlas-sw" /> {tr("worse")}
      </span>
      <span>{tr("Click a column to sort.")}</span>
    </p>
  );
}
const pctS = (v: number) => `${Math.round(v * 10) / 10}%`;
const months = (m: number) => (m < 0.05 ? tr("none") : tr("{{n}} months' pay", { n: Math.round(m * 10) / 10 }));

export function Countries({ s }: { s: GameState }) {
  const y = year(s),
    hq = s.company ? hqCountry(s) : cityById(homeCityOf(s)).cc;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the game state is one object changed in place (store.ts), so the memo is keyed on fields that change; the year and your staff
  const rows = useMemo(() => countryRows(s, y), [y, s.people.length]);
  const [view, setView] = useDeepTab<"profile" | "compare" | "all">("countries", "profile");
  // [#105] a link from elsewhere (e.g. a home abroad you can't buy yet) opens that country
  const [cc, setCc] = useState(() => {
    const d = sessionStorage.getItem("sf.deep.country");
    sessionStorage.removeItem("sf.deep.country");
    return d || hq;
  });
  const [cmp, setCmp] = useState<string[]>(() => [...new Set([hq, "DE", "PL", "US"])].slice(0, 4));
  const open = (c: string) => {
    setCc(c);
    setView("profile");
    document.querySelector(".main")?.scrollTo(0, 0);
  };
  const officeCcs = [...new Set(s.offices.map((o) => cityById(o.city).cc))];
  const staffCcs = new Set(s.people.map((p) => workPlace(s, p).cc));
  const countryName = (code: string) => cname(code, rows.find((r) => r.cc === code)?.l ?? code);
  const showCountry = (code: string) => {
    setCc(code);
    setView("profile");
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="cardh">
        <div>
          <span className="eyebrow">{tr("Countries")}</span>
          <h2 style={{ margin: 0 }}>{tr("The rules of {{y}}, country by country", { y })}</h2>
        </div>
        <span className="small mute">{tr("{{n}} countries · amounts in euros, local currency in brackets", { n: rows.length })}</span>
      </div>
      <section className="card stack" style={{ gap: 8 }} data-countries-briefing="">
        <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
          <div>
            <b>{tr("Where you operate")}</b>
            <div className="small mute">{tr("Your home base and where your people and offices are.")}</div>
          </div>
          <button type="button" className="btn sm" onClick={() => setView("compare")}>
            {tr("Compare countries")}
          </button>
        </div>
        <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
          <Pill k="acc">
            <span aria-hidden="true">{flag(hq)}</span> {tr("Your headquarters")} · {countryName(hq)}
          </Pill>
          {officeCcs
            .filter((c) => c !== hq)
            .map((c) => (
              <button key={c} type="button" className="chip" onClick={() => showCountry(c)}>
                <span aria-hidden="true">{flag(c)}</span> {countryName(c)} · {tr("Offices")}
              </button>
            ))}
          {[...staffCcs]
            .filter((c) => c !== hq && !officeCcs.includes(c))
            .map((c) => (
              <button key={c} type="button" className="chip" onClick={() => showCountry(c)}>
                <span aria-hidden="true">{flag(c)}</span> {countryName(c)}
              </button>
            ))}
          <span className="small mute">{tr("{{n}} people in {{m}} countries", { n: s.people.length, m: staffCcs.size })}</span>
        </div>
      </section>
      <Tabs
        tabs={[
          ["profile", tr("Profile")],
          ["compare", tr("Compare")],
          ["all", tr("All countries")],
        ]}
        cur={view}
        set={setView}
      />
      {view === "profile" ? (
        <div className="split">
          <Picker rows={rows} cur={[cc]} pick={setCc} hq={hq} />
          <Profile s={s} cc={cc} hq={hq} />
        </div>
      ) : view === "compare" ? (
        <div className="split">
          <Picker
            rows={rows}
            cur={cmp}
            hq={hq}
            multi
            pick={(c) => setCmp((l) => (l.includes(c) ? l.filter((x) => x !== c) : l.length >= 4 ? [...l.slice(1), c] : [...l, c]))}
          />
          <Compare s={s} ccs={cmp} rows={rows} open={open} />
        </div>
      ) : (
        <AllTable rows={rows} hq={hq} open={open} y={y} />
      )}
    </div>
  );
}

/** search + region chips + the list */
function Picker({
  rows,
  cur,
  pick,
  hq,
  multi,
}: {
  rows: CountryRow[];
  cur: string[];
  pick: (cc: string) => void;
  hq: string;
  multi?: boolean;
}) {
  const [q, setQ] = useState(""),
    [cont, setCont] = useState<Continent | "">("");
  const lab = contLabels(),
    qq = q.trim().toLowerCase();
  const list = rows
    .filter(
      (r) =>
        (!cont || r.cont === cont) &&
        (!qq || r.l.toLowerCase().includes(qq) || cname(r.cc, r.l).toLowerCase().includes(qq) || r.cc.toLowerCase() === qq),
    )
    .sort((a, b) => (b.cc === hq ? 1 : 0) - (a.cc === hq ? 1 : 0) || cname(a.cc, a.l).localeCompare(cname(b.cc, b.l)));
  return (
    <div className="card stack atlas-pick" style={{ gap: 8 }}>
      <input
        type="search"
        placeholder={tr("Search a country")}
        aria-label={tr("Search a country")}
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      <div className="chips" role="group" aria-label={tr("Region")}>
        <button className="chip" aria-pressed={!cont} onClick={() => setCont("")}>
          {tr("All")}
        </button>
        {CONTS.map((c, i) => (
          <button key={c} className="chip" aria-pressed={cont === c} onClick={() => setCont(cont === c ? "" : c)}>
            {lab[i]}
          </button>
        ))}
      </div>
      {multi && (
        <p className="tiny mute" style={{ margin: 0 }}>
          {tr("Pick up to four. {{n}} chosen.", { n: cur.length })}
        </p>
      )}
      <div className="atlas-listh tiny mute" aria-hidden="true">
        <span>{tr("Country")}</span>
        <span>{tr("Corporate tax")}</span>
      </div>
      <ul className="atlas-list" aria-label={tr("Countries")}>
        {list.map((r) => (
          <li key={r.cc}>
            <button className="atlas-item" aria-pressed={cur.includes(r.cc)} onClick={() => pick(r.cc)}>
              <span aria-hidden="true" className="atlas-flag">
                {flag(r.cc)}
              </span>
              <span className="atlas-nm">
                {cname(r.cc, r.l)}
                {r.cc === hq && <span className="tiny mute"> · {tr("you")}</span>}
              </span>
              <span className="tiny mute num" title={tr("Corporate tax")}>
                {r.kept ? "0%" : pctS(r.cit)}
              </span>
            </button>
          </li>
        ))}
        {!list.length && <li className="small mute">{tr("No country matches.")}</li>}
      </ul>
    </div>
  );
}

function Section({ title, children, note, wide }: { title: string; children: ReactNode; note?: ReactNode; wide?: boolean }) {
  return (
    <section className={cls("card stack", wide && "atlas-wide")} style={{ gap: 8 }} aria-label={title}>
      <div className="cardh">
        <h3>{title}</h3>
      </div>
      {children}
      {note && (
        <p className="tiny mute" style={{ margin: 0 }}>
          {note}
        </p>
      )}
    </section>
  );
}
/** [#90] what the founder needs to go and live there: free movement, or the residence permits open to them today */
/** [#104] your applications for this country: when, which permit, when to expect an answer, and the decision */
export function Applications({ s, cc, kind }: { s: GameState; cc: string; kind: "stay" | "prop" }) {
  const open = (s.permits ?? []).filter((p) => p.kind === kind && p.dest === cc),
    done = (s.permitLog ?? []).filter((p) => p.kind === kind && p.dest === cc).reverse();
  if (!open.length && !done.length) return null;
  return (
    <div className="scroll">
      <table className="table">
        <caption className="sr-only">{tr("Your applications")}</caption>
        <thead>
          <tr>
            <th>{tr("Your applications")}</th>
            <th>{tr("Applied")}</th>
            <th>{tr("Answer")}</th>
            <th>{tr("Decision")}</th>
          </tr>
        </thead>
        <tbody>
          {open.map((p) => (
            <tr key={p.id}>
              <td>{tr(p.routeName)}</td>
              <td className="num">{shortDate(s, p.start)}</td>
              <td className="num">
                {tr("expected around {{date}}", { date: shortDate(s, p.ready) })}
                <div className="tiny mute">{tr("in about {{d}} days", { d: Math.max(0, p.ready - s.day) })}</div>
              </td>
              <td>
                <Pill k="info">{tr("Waiting")}</Pill>
              </td>
            </tr>
          ))}
          {done.map((p, i) => (
            <tr key={"d" + i}>
              <td>{tr(p.routeName)}</td>
              <td className="num">{shortDate(s, p.start)}</td>
              <td className="num">{shortDate(s, p.decided)}</td>
              <td>{p.ok ? <Pill k="good">{tr("Granted")}</Pill> : <Pill k="bad">{tr("Refused")}</Pill>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function MoveThere({ s, cc, m }: { s: GameState; cc: string; m: (v: number) => string }) {
  const r = residenceInfo(s, cc),
    nat = cname(r.citizen, r.citizen),
    days = r.pending ? Math.max(0, r.pending.ready - s.day) : 0;
  const what = (k: string) =>
    k === "nomad" ? tr("remote work for employers and clients abroad only") : tr("freelance and register a company");
  return (
    <Section
      title={tr("Moving there")}
      wide
      note={tr(
        "Your income tax follows where you live: moving makes you a tax resident there. Fees are paid from your own account; proof of means is your savings (plus your company's cash for a company route). Permits are renewed as long as you live there.",
      )}
    >
      {r.here ? (
        <Row l={tr("You")} v={tr("live here")} />
      ) : r.free ? (
        <>
          <Row l={tr("As a citizen of {{country}}", { country: nat })} v={tr("free to live, work and found a company here")} />
          {r.eea && (
            <p className="tiny" style={{ margin: 0 }}>
              {tr("EU free movement (Directive 2004/38/EC): just register as a resident within three months of moving.")}
            </p>
          )}
        </>
      ) : r.held ? (
        <Row l={tr(r.held.name)} v={tr("yours: {{what}}", { what: what(r.held.kind) })} />
      ) : (
        <>
          <p className="small" style={{ margin: 0 }}>
            {tr("As a citizen of {{country}}, you need a residence permit to live here.", { country: nat })}
            {r.pending && " " + tr("Your {{route}} application: a decision in about {{d}} days.", { route: tr(r.pending.name), d: days })}
          </p>
          <div className="scroll">
            <table className="table">
              <caption className="sr-only">{tr("Residence permits")}</caption>
              <thead>
                <tr>
                  <th>{tr("Permit")}</th>
                  <th>{tr("Lets you")}</th>
                  <th className="r">{tr("Means to show")}</th>
                  <th className="r">{tr("Fees")}</th>
                  <th className="r">{tr("Wait")}</th>
                  <th className="r">{tr("Refused")}</th>
                  <th>
                    <span className="sr-only">{tr("Apply")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {r.routes.map((x) => (
                  <tr key={x.id + x.name}>
                    <td>{tr(x.name)}</td>
                    <td className="small">{what(x.kind)}</td>
                    <td className={cls("r num", x.means >= x.funds ? "t-good" : "t-bad")}>
                      {m(x.funds)}
                      <div className="tiny">{x.means >= x.funds ? tr("✓ you have it") : tr("✗ you have {{v}}", { v: fmt$(x.means) })}</div>
                    </td>
                    <td className="r num">{m(x.fee)}</td>
                    <td className="r num">{tr("{{a}}–{{b}} days", { a: x.days[0], b: x.days[1] })}</td>
                    <td className="r num">{Math.round(x.refuse * 100)}%</td>
                    <td>
                      <button
                        className="btn sm"
                        disabled={!!x.why}
                        title={x.why || undefined}
                        onClick={() => dispatch({ t: "applyResidence", cc, route: x.id })}
                      >
                        {tr("Apply")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      <Applications s={s} cc={cc} kind="stay" />
    </Section>
  );
}
/** [#112] owning a home there: the rules the game applies to homes in that country, this year */
export function OwningThere({ s, cc }: { s: GameState; cc: string }) {
  const r = propRules(cc),
    i = r.info(year(s));
  return (
    <Section
      title={tr("Owning a home")}
      wide
      note={
        r.own
          ? tr("These are the rules the game applies to homes you own there. Rent is taxed in the country where the home is.")
          : tr("Approximate: this country doesn't have its own rules in the game yet. Rent is taxed in the country where the home is.")
      }
    >
      <Row l={tr("Property tax")} v={i.tax} />
      <Row l={tr("Tax on rent")} v={i.rent} />
      <Row l={tr("Shortest lease")} v={i.lease} />
      <Row l={tr("Early mortgage repayment")} v={i.prepay} />
    </Section>
  );
}
/** [#96] the rules for foreigners buying a home there, and what they mean for you */
export function BuyThere({ s, cc, m }: { s: GameState; cc: string; m: (v: number) => string }) {
  const city = CITIES.find((c) => c.cc === cc)?.id;
  if (!city) return null;
  const rules = buyCheck(s, city, "house").rules.concat(
      CITIES.filter((c) => c.cc === cc && c.id !== city).flatMap((c) => buyCheck(s, c.id, "house").rules.filter((r) => r.city)),
    ),
    who = { foreign: tr("foreigners"), nonres: tr("foreigners living abroad"), nonEea: tr("non-EU citizens") };
  const status = (type: string, live: boolean) => {
    const c = buyCheck(s, city, type, live);
    if (c.ban) return <span className="bad">{tr("not allowed")}</span>;
    if (c.permit) return c.pending ? tr("permit: waiting") : tr("needs a permit");
    if (c.held) return <span className="good">{tr("permit held")}</span>;
    return c.tax ? tr("+{{p}}% tax", { p: Math.round(c.tax * 100) }) : <span className="good">{tr("free to buy")}</span>;
  };
  const need = buyCheck(s, city, "house").permit ?? buyCheck(s, city, "house", true).permit;
  return (
    <Section
      title={tr("Buying property")}
      wide
      note={tr(
        "Rules for foreigners buying a home, as they stand this year. A permit to buy is valid for 12 months; fees come from your own account.",
      )}
    >
      {rules.length ? (
        rules.map((r, i) => (
          <Row
            key={i}
            l={tr(r.name) + (r.city ? ` (${tx(cityById(r.city).l)})` : "")}
            v={
              (r.effect === "ban"
                ? tr("banned")
                : r.effect === "permit"
                  ? tr("permit needed")
                  : tr("+{{p}}% tax", { p: Math.round((r.rate ?? 0) * 100) })) +
              " · " +
              who[r.who] +
              (r.what === "house" ? " · " + tr("houses with land") : "")
            }
          />
        ))
      ) : (
        <Row l={tr("Foreign buyers")} v={tr("no restrictions")} />
      )}
      {cc !== residenceInfo(s, cc).citizen && (
        <div className="scroll">
          <table className="table">
            <caption className="sr-only">{tr("What you can buy")}</caption>
            <thead>
              <tr>
                <th>{tr("You")}</th>
                <th>{tr("A flat")}</th>
                <th>{tr("A house with land")}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>{tr("To live in")}</td>
                <td>{status("flat", true)}</td>
                <td>{status("house", true)}</td>
              </tr>
              <tr>
                <td>{tr("To let")}</td>
                <td>{status("flat", false)}</td>
                <td>{status("house", false)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
      {need?.permit && !buyCheck(s, city, "house").pending && (
        <div className="row between small" style={{ gap: 8, flexWrap: "wrap" }}>
          <span>
            {tr("{{name}}: {{fee}} · {{a}}–{{b}} days · {{p}}% refused", {
              name: tr(need.permit.name),
              fee: m(need.permit.fee),
              a: need.permit.days[0],
              b: need.permit.days[1],
              p: Math.round(need.permit.refuse * 100),
            })}
          </span>
          <button className="btn sm" onClick={() => dispatch({ t: "applyBuyPermit", cc })}>
            {tr("Apply")}
          </button>
        </div>
      )}
      <Applications s={s} cc={cc} kind="prop" />
    </Section>
  );
}
function Row({ l, v }: { l: ReactNode; v: ReactNode }) {
  return (
    <div className="row between small">
      <span className="mute">{l}</span>
      <span className="num" style={{ textAlign: "right" }}>
        {v}
      </span>
    </div>
  );
}

/** one country, every system */
function Profile({ s, cc, hq }: { s: GameState; cc: string; hq: string }) {
  const y = year(s),
    // biome-ignore lint/correctness/useExhaustiveDependencies: a country's facts change with the country and the year (the state object is changed in place)
    f = useMemo(() => countryFacts(s, cc, y), [cc, y]),
    hist = useMemo(() => countrySeries(cc, y), [cc, y]);
  const m = (v: number) => money(cc, y, v),
    mo = (v: number) => <Mo cc={cc} y={y} v={v} />,
    t = f.taxes,
    reg = f.dev.regular,
    cost = Math.round(reg * (1 + t.ss / 100));
  const fx = fxRate(cc, y),
    mine = s.offices.some((o) => cityById(o.city).cc === cc);
  const yl = (i: number) => String(hist[i].y);
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="card atlas-hero">
        <span className="atlas-big" aria-hidden="true">
          {flag(cc)}
        </span>
        <div className="stack" style={{ gap: 4 }}>
          <h2 style={{ margin: 0 }}>{cname(cc, f.l)}</h2>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Pill>{contLabels()[CONTS.indexOf(f.cont)]}</Pill>
            {f.permits.eu && <Pill k="info">{tr("EU / EEA: free movement")}</Pill>}
            {cc === hq && <Pill k="acc">{s.company ? tr("Your headquarters") : tr("You live here")}</Pill>}
            {mine && cc !== hq && <Pill k="info">{tr("You have an office here")}</Pill>}
            <Pill>
              {fx
                ? tr("{{code}} · {{r}} per €", {
                    code: fx.cur.code,
                    r: fx.rate >= 100 ? Math.round(fx.rate) : Math.round(fx.rate * 1000) / 1000,
                  })
                : tr("Pays in euros")}
            </Pill>
          </div>
        </div>
      </div>
      <div className="kpis atlas-kpis">
        <Kpi
          l={tr("Corporate tax")}
          v={t.kept ? tr("0% kept") : pctS(t.cit)}
          sub={t.kept ? tr("{{v}} when paid out", { v: pctS(t.cit) }) : undefined}
        />
        <Kpi l={tr("Employer social security")} v={pctS(t.ss)} sub={tr("on top of gross pay")} />
        <Kpi l={tr("Regular developer")} v={mo(reg)} sub={tr("gross a month · {{v}} net", { v: m(t.pay[1].net) })} />
        <Kpi l={tr("Cost to employ")} v={mo(cost)} sub={tr("a month, with social security")} />
        <Kpi l={tr("Set up a company")} v={f.company.setup <= 1 ? tr("a day") : tr("{{n}} days", { n: f.company.setup })} />
        <Kpi l={tr("Paid holiday")} v={tr("{{n}} days", { n: f.employment.vac })} sub={tr("working days a year")} />
      </div>
      <div className="atlas-grid">
        <Section
          wide
          title={tr("Taxes on pay")}
          note={
            t.pay[0].own
              ? tr("Income tax as the law sets it for that year.")
              : tr("No schedule of its own in the game yet: Spain's structure, scaled to local pay.")
          }
        >
          <div className="scroll">
            <SortableTable className="table">
              <caption className="sr-only">{tr("Gross to net pay a month")}</caption>
              <thead>
                <tr>
                  <th>{tr("Gross a month")}</th>
                  <th className="r">{tr("Social security")}</th>
                  <th className="r">{tr("Income tax")}</th>
                  <th className="r">{tr("Net")}</th>
                  <th className="r">{tr("Rate")}</th>
                </tr>
              </thead>
              <tbody>
                {t.pay.map((p) => (
                  <tr key={p.gross}>
                    <td data-sort={p.gross} className="num">
                      {mo(p.gross)}
                    </td>
                    <td data-sort={p.ss} className="r num">
                      {mo(p.ss)}
                    </td>
                    <td data-sort={p.tax} className="r num">
                      {mo(p.tax)}
                    </td>
                    <td data-sort={p.net} className="r num t-good">
                      <b>{mo(p.net)}</b>
                    </td>
                    <td data-sort={p.rate} className={cls("r num", p.rate >= 0.35 ? "t-bad" : p.rate <= 0.15 ? "t-good" : "")}>
                      {Math.round(p.rate * 100)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </SortableTable>
          </div>
          <div
            className="atlas-net"
            role="img"
            aria-label={tr("Of {{g}} gross: {{n}} net, {{ss}} social security, {{t}} income tax", {
              g: m(t.pay[1].gross),
              n: m(t.pay[1].net),
              ss: m(t.pay[1].ss),
              t: m(t.pay[1].tax),
            })}
          >
            <i style={{ flexGrow: t.pay[1].net, background: "var(--good)" }} />
            <i style={{ flexGrow: t.pay[1].ss, background: "var(--info)" }} />
            <i style={{ flexGrow: Math.max(0.001, t.pay[1].tax), background: "var(--warn)" }} />
          </div>
          <div className="row tiny mute" style={{ gap: 12 }}>
            <span>
              ■ <span className="good">{tr("Net")}</span>
            </span>
            <span>
              ■ <span className="info">{tr("Social security")}</span>
            </span>
            <span>
              ■ <span className="warn">{tr("Income tax")}</span>
            </span>
          </div>
          <Row
            l={tr("Self-employed contributions")}
            v={
              cc === "ES"
                ? tr("RETA: see Company → Paperwork")
                : t.self.monthly != null
                  ? tr("{{v}} a month ({{n}})", { v: m(t.self.monthly), n: t.self.name ?? "" })
                  : tr("not modelled: Spain's, scaled to local prices")
            }
          />
        </Section>
        <Section
          title={tr("Companies")}
          note={f.company.forms[0].known ? undefined : tr("Generic legal forms: this country's registry isn't modelled in detail.")}
        >
          <SortableTable className="table">
            <caption className="sr-only">{tr("Legal forms")}</caption>
            <thead>
              <tr>
                <th>{tr("Legal form")}</th>
                <th className="r">{tr("Registration")}</th>
                <th className="r">{tr("Share capital")}</th>
              </tr>
            </thead>
            <tbody>
              {f.company.forms.map((x) => (
                <tr key={x.form}>
                  <td>
                    {x.local}
                    {x.notary && <div className="tiny mute">{tr("needs a notary")}</div>}
                  </td>
                  <td
                    data-sort={x.fee}
                    className={cls(
                      "r num",
                      tint(
                        x.fee,
                        f.company.forms.map((q) => q.fee),
                      ),
                    )}
                  >
                    {mo(x.fee)}
                  </td>
                  <td data-sort={x.capital ? (x.capital.eur ?? (x.capital.cur === "EUR" ? x.capital.amt : 0)) : 0} className="r num">
                    {x.form === "sole" ? (
                      "—"
                    ) : x.capital ? (
                      x.capital.eur != null || x.capital.cur === "EUR" ? (
                        mo(x.capital.eur ?? x.capital.amt)
                      ) : (
                        `${x.capital.amt.toLocaleString(locale())} ${x.capital.cur}`
                      )
                    ) : (
                      <span className="t-good atlas-chip">{tr("no minimum")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </SortableTable>
          <Row l={tr("Days to set up")} v={f.company.setup <= 1 ? tr("a day") : tr("{{n}} days", { n: f.company.setup })} />
          <Row l={tr("A subsidiary's running costs")} v={tr("{{v}} a month", { v: m(f.company.entity) })} />
        </Section>
        <Section title={tr("Employment law")} note={tr("For a regular developer on {{v}} a month, let go without cause.", { v: m(reg) })}>
          <Row l={tr("Probation")} v={tr("{{n}} months", { n: f.employment.probation })} />
          <Row l={tr("Paid holiday")} v={tr("{{n}} working days", { n: f.employment.vac })} />
          {f.employment.sev.map((x) => (
            <Row
              key={x.yrs}
              l={x.yrs === 1 ? tr("Letting go after a year") : tr("Letting go after {{n}} years", { n: x.yrs })}
              v={
                <>
                  {mo(x.amt)} <span className="tiny mute">({months(x.months)})</span>
                </>
              }
            />
          ))}
          <Row
            l={tr("Non-compete")}
            v={
              f.employment.nc.max
                ? tr("up to {{n}} months, {{p}}% of pay", { n: f.employment.nc.max, p: Math.round(f.employment.nc.pay * 100) })
                : tr("not enforceable")
            }
          />
        </Section>
        <Section title={tr("Work permits")} note={tr("For a senior developer from outside the EU (here: India).")}>
          <Row l={tr("EU citizens")} v={f.permits.eu ? tr("free to work") : tr("need a permit")} />
          {f.permits.routes.map((r) => (
            <Row
              key={r.name}
              l={tr(r.name)}
              v={tr("{{d}} days · {{v}} · {{p}}% refused", { d: r.days, v: m(r.fee), p: Math.round(r.refuse * 100) })}
            />
          ))}
          {!f.permits.routes.length && <Row l={tr("Routes")} v={tr("no permit needed")} />}
        </Section>
        <MoveThere s={s} cc={cc} m={m} />
        <BuyThere s={s} cc={cc} m={m} />
        <OwningThere s={s} cc={cc} />
      </div>
      <Section
        title={tr("Offices and pay by city")}
        note={tr(
          "Office rents, prices and coworking desks from CBRE, JLL, Cushman & Wakefield and Knight Frank city reports (2019 base, moved with each city's cycle in the game).",
        )}
      >
        {f.prices.length ? (
          <>
            <TintKey />
            <div className="scroll">
              <SortableTable className="table">
                <caption className="sr-only">{tr("Cities")}</caption>
                <thead>
                  <tr>
                    <th>{tr("City")}</th>
                    <th className="r">{tr("Office rent /m² a month")}</th>
                    <th className="r">{tr("Office to buy /m²")}</th>
                    <th className="r">{tr("Coworking desk")}</th>
                    <th className="r">{tr("Regular developer")}</th>
                  </tr>
                </thead>
                <tbody>
                  {f.prices.map((c) => (
                    <tr key={c.id}>
                      <td data-sort={c.l}>{tr(c.l)}</td>
                      <td
                        data-sort={c.rent}
                        className={cls(
                          "r num",
                          tint(
                            c.rent,
                            f.prices.map((q) => q.rent),
                          ),
                        )}
                      >
                        {mo(c.rent)}
                      </td>
                      <td
                        data-sort={c.price}
                        className={cls(
                          "r num",
                          tint(
                            c.price,
                            f.prices.map((q) => q.price),
                          ),
                        )}
                      >
                        {mo(c.price)}
                      </td>
                      <td
                        data-sort={c.desk}
                        className={cls(
                          "r num",
                          tint(
                            c.desk,
                            f.prices.map((q) => q.desk),
                          ),
                        )}
                      >
                        {mo(c.desk)}
                      </td>
                      <td
                        data-sort={c.pay}
                        className={cls(
                          "r num",
                          tint(
                            c.pay,
                            f.prices.map((q) => q.pay),
                          ),
                        )}
                      >
                        {mo(c.pay)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </SortableTable>
            </div>
          </>
        ) : (
          <p className="small mute">{tr("No cities here in the game: you can still hire people who live here, remotely.")}</p>
        )}
      </Section>
      <div className="atlas-grid">
        <Section title={tr("Taxes over time")}>
          {hist.length < 2 ? (
            <p className="small mute">{tr("History builds up as the years go by: come back next year.")}</p>
          ) : (
            <Chart
              label={tr("Corporate tax and employer social security, {{a}}–{{b}}", { a: hist[0].y, b: y })}
              series={[
                { v: hist.map((h) => h.cit), c: SER[0], name: tr("Corporate tax") },
                { v: hist.map((h) => h.ss), c: SER[1], name: tr("Employer social security") },
              ]}
              fmt={(v) => `${Math.round(v)}%`}
              zero
              xl={yl}
              labels={[String(hist[0].y), String(y)]}
            />
          )}
        </Section>
        <Section title={tr("Developer pay over time")}>
          {hist.length < 2 ? (
            <p className="small mute">{tr("History builds up as the years go by: come back next year.")}</p>
          ) : (
            <Chart
              label={tr("A regular developer's pay a month, gross and net, {{a}}–{{b}}", { a: hist[0].y, b: y })}
              series={[
                { v: hist.map((h) => h.dev), c: SER[0], name: tr("Gross") },
                { v: hist.map((h) => h.net), c: SER[1], name: tr("Net"), area: true },
              ]}
              fmt={(v) => money(cc, y, v)}
              zero
              xl={yl}
              labels={[String(hist[0].y), String(y)]}
            />
          )}
        </Section>
      </div>
      {f.notes.length > 0 && (
        <Section title={tr("Worth knowing in {{y}}", { y })}>
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {f.notes.map((n) => (
              <li key={n}>{tr(n)}</li>
            ))}
          </ul>
        </Section>
      )}
    </div>
  );
}

type Metric = { id: string; l: string; v: (r: CountryRow) => number; f: (r: CountryRow) => string; low: boolean };
/** up to four countries side by side: a bar per country for each measure, then their history */
function Compare({ s, ccs, rows, open }: { s: GameState; ccs: string[]; rows: CountryRow[]; open: (cc: string) => void }) {
  const y = year(s),
    sel = ccs.map((c) => rows.find((r) => r.cc === c)!).filter(Boolean);
  const [hm, setHm] = useState<"cit" | "ss" | "dev" | "net">("dev");
  const M: Metric[] = [
    { id: "cost", l: tr("Cost to employ a regular developer"), v: (r) => r.cost, f: (r) => money(r.cc, y, r.cost), low: true },
    { id: "dev", l: tr("Regular developer, gross a month"), v: (r) => r.dev, f: (r) => money(r.cc, y, r.dev), low: true },
    { id: "net", l: tr("…and what they take home"), v: (r) => r.net, f: (r) => money(r.cc, y, r.net), low: false },
    { id: "cit", l: tr("Corporate tax"), v: (r) => (r.kept ? 0 : r.cit), f: (r) => (r.kept ? tr("0% kept") : pctS(r.cit)), low: true },
    { id: "ss", l: tr("Employer social security"), v: (r) => r.ss, f: (r) => pctS(r.ss), low: true },
    { id: "setup", l: tr("Days to set up a company"), v: (r) => r.setup, f: (r) => String(r.setup), low: true },
    { id: "rent", l: tr("Cheapest office rent /m²"), v: (r) => r.rent, f: (r) => (r.rent ? money(r.cc, y, r.rent) : "—"), low: true },
    { id: "vac", l: tr("Paid holiday, days"), v: (r) => r.vac, f: (r) => String(r.vac), low: false },
  ];
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on which countries are picked (their codes) and the year
  const hist = useMemo(() => sel.map((r) => countrySeries(r.cc, y)), [ccs.join(), y]);
  if (!sel.length) return <p className="small mute">{tr("Pick countries on the left to compare them.")}</p>;
  const HM: Record<typeof hm, [string, (v: number) => string]> = {
    cit: [tr("Corporate tax"), (v) => `${Math.round(v)}%`],
    ss: [tr("Employer social security"), (v) => `${Math.round(v)}%`],
    dev: [tr("Regular developer"), (v) => fmt$(v)],
    net: [tr("Net pay"), (v) => fmt$(v)],
  };
  return (
    <div className="stack" style={{ gap: 12 }}>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        {sel.map((r, i) => (
          <button key={r.cc} className="btn sm" onClick={() => open(r.cc)}>
            <i className="atlas-key" style={{ background: SER[i] }} aria-hidden="true" /> {flag(r.cc)} {cname(r.cc, r.l)} · {tr("profile")}
          </button>
        ))}
      </div>
      <div className="atlas-grid">
        {M.map((mt) => {
          const max = Math.max(...sel.map(mt.v), 1e-9),
            best = mt.low ? Math.min(...sel.map(mt.v).filter((v) => v > 0)) : Math.max(...sel.map(mt.v));
          return (
            <section key={mt.id} className="card stack" style={{ gap: 6 }} aria-label={mt.l}>
              <h3 className="small" style={{ margin: 0 }}>
                {tx(mt.l)}
              </h3>
              {sel.map((r, i) => (
                <div key={r.cc} className="atlas-cbar">
                  <span className="small">
                    {flag(r.cc)} {cname(r.cc, r.l)}
                  </span>
                  <span className="atlas-track">
                    <i style={{ width: `${Math.max(2, (mt.v(r) / max) * 100)}%`, background: SER[i] }} />
                  </span>
                  <span className="small num">
                    {mt.f(r)}
                    {sel.length > 1 && mt.v(r) === best && (
                      <>
                        {" "}
                        <Pill k="good">{mt.low ? tr("lowest") : tr("highest")}</Pill>
                      </>
                    )}
                  </span>
                </div>
              ))}
            </section>
          );
        })}
      </div>
      <Section title={tr("Over time")}>
        <div className="chips" role="group" aria-label={tr("Measure")}>
          {(Object.keys(HM) as (typeof hm)[]).map((k) => (
            <button key={k} className="chip" aria-pressed={hm === k} onClick={() => setHm(k)}>
              {HM[k][0]}
            </button>
          ))}
        </div>
        {(hist[0]?.length ?? 0) < 2 ? (
          <p className="small mute">{tr("History builds up as the years go by: come back next year.")}</p>
        ) : (
          <Chart
            label={tr("{{m}}, {{a}}–{{b}}", { m: HM[hm][0], a: hist[0][0].y, b: y })}
            series={sel.map((r, i) => ({ v: hist[i].map((h) => h[hm]), c: SER[i], name: cname(r.cc, r.l) }))}
            fmt={HM[hm][1]}
            zero
            xl={(i) => String(hist[0][i].y)}
            labels={[String(hist[0][0].y), String(y)]}
          />
        )}
      </Section>
    </div>
  );
}

/** every country in one table */
function AllTable({ rows, hq, open, y }: { rows: CountryRow[]; hq: string; open: (cc: string) => void; y: number }) {
  const [cont, setCont] = useState<Continent | "">(""),
    lab = contLabels();
  const list = rows.filter((r) => !cont || r.cont === cont).sort((a, b) => cname(a.cc, a.l).localeCompare(cname(b.cc, b.l)));
  const col = (f: (r: CountryRow) => number) => list.map(f),
    C = {
      cit: col((r) => (r.kept ? 0 : r.cit)),
      ss: col((r) => r.ss),
      dev: col((r) => r.dev),
      cost: col((r) => r.cost),
      setup: col((r) => r.setup),
    };
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="chips" role="group" aria-label={tr("Region")}>
        <button className="chip" aria-pressed={!cont} onClick={() => setCont("")}>
          {tr("All")}
        </button>
        {CONTS.map((c, i) => (
          <button key={c} className="chip" aria-pressed={cont === c} onClick={() => setCont(cont === c ? "" : c)}>
            {lab[i]}
          </button>
        ))}
      </div>
      <TintKey />
      <div className="card pad0 scroll">
        <SortableTable className="table">
          <caption className="sr-only">{tr("Every country in {{y}}", { y })}</caption>
          <thead>
            <tr>
              <th>{tr("Country")}</th>
              <th className="r">{tr("Corporate tax")}</th>
              <th className="r">{tr("Employer social security")}</th>
              <th className="r">{tr("Regular dev")}</th>
              <th className="r">{tr("Net")}</th>
              <th className="r">{tr("Cost to employ")}</th>
              <th className="r">{tr("Days to set up")}</th>
              <th className="r">{tr("Holiday")}</th>
              <th>{tr("EU")}</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r) => (
              <tr key={r.cc} className={r.cc === hq ? "sel" : undefined}>
                <td data-sort={cname(r.cc, r.l)}>
                  <button className="linkbtn" onClick={() => open(r.cc)}>
                    <span aria-hidden="true">{flag(r.cc)}</span> {cname(r.cc, r.l)}
                  </button>
                </td>
                <td data-sort={r.kept ? 0 : r.cit} className={cls("r num", tint(r.kept ? 0 : r.cit, C.cit))}>
                  {r.kept ? tr("0% kept") : pctS(r.cit)}
                </td>
                <td data-sort={r.ss} className={cls("r num", tint(r.ss, C.ss))}>
                  {pctS(r.ss)}
                </td>
                <td data-sort={r.dev} className={cls("r num", tint(r.dev, C.dev))}>
                  <Mo cc={r.cc} y={y} v={r.dev} />
                </td>
                <td data-sort={r.net} className="r num">
                  <Mo cc={r.cc} y={y} v={r.net} />
                </td>
                <td data-sort={r.cost} className={cls("r num", tint(r.cost, C.cost))}>
                  <b>
                    <Mo cc={r.cc} y={y} v={r.cost} />
                  </b>
                </td>
                <td data-sort={r.setup} className={cls("r num", tint(r.setup, C.setup))}>
                  {r.setup}
                </td>
                <td data-sort={r.vac} className="r num">
                  {r.vac}
                </td>
                <td data-sort={r.eu ? 1 : 0}>{r.eu ? <Pill k="info">{tr("EU / EEA")}</Pill> : "—"}</td>
              </tr>
            ))}
          </tbody>
        </SortableTable>
      </div>
      <p className="dim tiny">
        {tr(
          "Headline rates from the OECD Tax Database and KPMG's rate tables, by year; pay at each country's typical level for a regular developer.",
        )}
      </p>
    </div>
  );
}
