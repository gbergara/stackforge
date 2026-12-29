import { numLoc } from "../../engine/core";
// [M141] Company → Company record: your business as the registry has it, drawn as its founding certificate.
import { tr, tx } from "../../i18n";
import type { GameState } from "../../engine";
import { year, fmt$ } from "../../engine";
import { dateStr } from "../../engine/core";
import { companyRecord, type Capital } from "../../engine/registry";
import { runAbroad, taxHome } from "../../engine/eresidency";
import { countryOf, at } from "../../engine/data/countries";
import { worldOf } from "../../engine/data/world";
import { CNAME, flag } from "../../engine/data/people";
import { locale } from "../../i18n";
/** the country's name in the player's language (CLDR names via Intl.DisplayNames) */
export const regionName = (cc: string) => {
  try {
    return new Intl.DisplayNames([locale()], { type: "region" }).of(cc) ?? CNAME[cc] ?? cc;
  } catch {
    return CNAME[cc] ?? cc;
  }
};
import { cityById } from "../../engine/data/offices";
const cityL = (_s: GameState, id: string) => cityById(id)?.l ?? id;

const CUR: Record<string, string> = {
  ESP: "pesetas",
  DEM: "Deutsche Mark",
  FRF: "francs",
  ITL: "lire",
  PTE: "escudos",
  NLG: "guilders",
  IEP: "Irish pounds",
  EEK: "kroons",
  GBP: "pounds",
};
const money = (c: Capital) => {
  const e2 = (v: number) =>
    new Intl.NumberFormat(numLoc(), {
      style: "currency",
      currency: "EUR",
      minimumFractionDigits: v % 1 ? 2 : 0,
      maximumFractionDigits: 2,
    }).format(v);
  const main = c.cur === "EUR" ? e2(c.amt) : `${c.amt.toLocaleString(numLoc())} ${tr(CUR[c.cur] ?? c.cur)}`;
  return c.eur != null ? `${main} (${e2(c.eur)})` : main;
};
export const curLabels = () => [
  tr("pesetas"),
  tr("Deutsche Mark"),
  tr("francs"),
  tr("lire"),
  tr("escudos"),
  tr("guilders"),
  tr("Irish pounds"),
  tr("kroons"),
  tr("pounds"),
];

export function CompanyRecord({ s }: { s: GameState }) {
  const r = companyRecord(s);
  if (!r)
    return (
      <div className="card empty">
        <b>{tr("No company yet")}</b>
        {tr("Register a business on the Paperwork tab and its record appears here.")}
      </div>
    );
  const me = s.people.find((p) => p.founder),
    country = regionName(r.cc),
    c = worldOf(r.cc) ?? countryOf(r.cc),
    y = year(s);
  const owners = (s.cap ?? []).filter((x) => x.pct > 0.05);
  const who = r.form === "sole" ? tr("Owner") : owners.length > 1 ? tr("Shareholders") : tr("Sole shareholder and director");
  const rows: [string, string][] = [
    [tr("Legal form"), tx(r.formName)],
    [tr("Registered office"), `${cityL(s, r.city)}, ${country}`],
    [r.form === "sole" ? tr("Tax ID") : tr("Company number"), r.id],
    [tr("Registered on"), dateStr(s, r.day)],
    [tr("Activity"), tx(r.activity)],
    ...(r.capital
      ? [[tr("Minimum share capital"), money(r.capital)] as [string, string]]
      : r.form !== "sole"
        ? [[tr("Minimum share capital"), tr("none required")] as [string, string]]
        : []),
    [who, owners.length > 1 ? owners.map((o) => `${tr(o.n)} ${Math.round(o.pct)}%`).join(" · ") : (me?.name ?? tr("You"))],
  ];
  return (
    <div className="grid" style={{ gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 16, alignItems: "start" }}>
      <article className="deed" aria-label={tr("Founding certificate of {{name}}", { name: r.name })}>
        <header className="deedhead">
          <span className="deedflag" aria-hidden="true">
            {flag(r.cc)}
          </span>
          <div>
            <div className="deedcountry">{country}</div>
            <div className="deedreg">{tx(r.registry)}</div>
          </div>
        </header>
        <div className="deedtitle">
          <i lang={r.known ? r.cc.toLowerCase() : undefined}>{tx(r.deed)}</i>
          <span>{tr("Founding document")}</span>
        </div>
        <h2 className="deedname">{tx(r.name)}</h2>
        <dl className="deedrows">
          {rows.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="deedtext">
          {r.form === "sole"
            ? tr(
                "{{who}} registers as self-employed in {{country}} to invoice clients for software work. The owner answers for the business's debts with their own savings.",
                { who: me?.name ?? tr("You"), country },
              )
            : tr("{{who}} founds {{name}}, a {{form}}, to develop, sell and support software. {{how}}", {
                who: me?.name ?? tr("You"),
                name: r.name,
                form: tx(r.formName),
                how: r.notary
                  ? tr("Signed before a notary in {{city}} and filed with the registry.", { city: cityL(s, r.city) })
                  : tr("Filed with the registry without a notary."),
              })}
        </p>
        <footer className="deedfoot">
          <div className="deedsign">
            <span className="sig">{me?.name ?? r.name}</span>
            <span className="small">{r.form === "sole" ? tr("Owner") : tr("Founder and director")}</span>
          </div>
          <div className="seal" role="img" aria-label={tr("Registry seal: registered in {{yr}}", { yr: r.yr })}>
            <span>{tr("Registered")}</span>
            <b>{r.yr}</b>
            <span>{r.cc}</span>
          </div>
        </footer>
      </article>
      <div className="stack" style={{ gap: 16 }}>
        <div className="card">
          <h3>{tr("History")}</h3>
          <ol className="tline">
            {r.hist.map((h, i) => (
              <li key={i}>
                <b>{dateStr(s, h.day)}</b>
                <span>{i === 0 ? tr("Registered as {{f}}", { f: tx(h.formName) }) : tr("Became a {{f}}", { f: tx(h.formName) })}</span>
              </li>
            ))}
            {s.bank && (
              <li>
                <b>{tr("Business account")}</b>
                <span>{tr("Opened")}</span>
              </li>
            )}
          </ol>
          {(s.company?.steps?.length ?? 0) > 1 && (
            <details className="small" style={{ marginTop: 10 }}>
              <summary>
                {tr("How it was registered: {{n}} steps, {{v}} in fees", {
                  n: s.company!.steps!.length,
                  v: fmt$(s.company!.steps!.reduce((a, x) => a + x.fee, 0)),
                })}
              </summary>
              <ul className="small mute">
                {s.company!.steps!.map((x, i) => (
                  <li key={i}>
                    {dateStr(s, x.day)} · {tx(x.l)}
                    {x.fee ? ` · ${fmt$(x.fee)}` : ""}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
        <div className="card">
          <h3>{tr("Registered in {{country}}", { country })}</h3>
          <dl className="kv">
            <div>
              <dt>{runAbroad(s) ? tr("Corporate tax, if run from here") : tr("Corporate tax")}</dt>
              <dd className="num">
                {at(c.cit, y)}%{c.distributed?.(y) ? tr(", only on profits paid out") : ""}
              </dd>
            </div>
            <div>
              <dt>{tr("Employer social security")}</dt>
              <dd className="num">{at(c.ss, y)}%</dd>
            </div>
            <div>
              <dt>{tr("Setting up took about")}</dt>
              <dd className="num">{tr("{{d}} days", { d: at(c.setup, r.yr) })}</dd>
            </div>
          </dl>
          {runAbroad(s) ? (
            <p className="small">
              <b>{tr("Taxed in {{home}}, not in {{country}}", { home: regionName(taxHome(s)), country })}</b>
              <br />
              <span className="mute">
                {tr(
                  "You run it from {{home}}, so it's tax-resident there: a company is taxed where it's effectively managed (OECD Model Tax Convention, art. 4). Its rates are on the Countries tab. To be taxed in {{country}}, run it from there: an office and a manager on the ground.",
                  { home: regionName(taxHome(s)), country },
                )}
              </span>
            </p>
          ) : (
            <p className="small mute">
              {tr(
                "A company is taxed where it's run. With e-Residency (from December 2014) you can also register an Estonian company online from anywhere.",
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
