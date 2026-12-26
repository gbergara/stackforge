// [#315] Office shortage card on Company → Offices: Head of People + CFO advise buying for the team's use.
import { fmt$, fmtK, type GameState } from "../engine";
import { officeAdvisorTitleKey, officeShortage } from "../engine/officeAdvice";
import { cityById } from "../engine/data/offices";
import { dispatch } from "./store";
import { tr, tx } from "../i18n";
import { Pill } from "./kit";
import { Flag } from "./face";

export function OfficeAdviceCard({ s, onListings }: { s: GameState; onListings?: () => void }) {
  const a = officeShortage(s);
  if (!a.short) return null;
  const advisors = [
    a.peopleLead ? `${a.peopleLead.name} (${tr(officeAdvisorTitleKey(a.peopleLead, "people"))})` : "",
    a.cfo ? `${a.cfo.name} (${tr(officeAdvisorTitleKey(a.cfo, "finance"))})` : "",
  ]
    .filter(Boolean)
    .join(" + ");
  return (
    <section className="card stack" data-office-advice="" aria-label={tr("Office space advice")}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <div className="eyebrow">{tr("Company → Offices")}</div>
          <h3 style={{ margin: "2px 0 0" }}>{tr("Office space is running short")}</h3>
          <span className="small mute">
            {advisors ? tr("{{who}} flag the shortage", { who: advisors }) : tr("People and Finance flag the shortage")}
          </span>
        </div>
        <Pill k="warn">{tr("{{n}} desks free", { n: a.free })}</Pill>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {tr(
          "{{free}} desks free for {{people}} people{{posts}}. You need about {{needed}} more for open roles and planned growth. Buying an office for your team to use is not an investment: it gives you desks (and a local entity) instead of paying rent.",
          {
            free: a.free,
            people: s.people.length,
            posts: a.openPosts ? tr(" ({{n}} already promised to open posts)", { n: a.openPosts.toFixed(1) }) : "",
            needed: a.needed,
          },
        )}
      </p>
      {a.candidates.length ? (
        <div className="stack" style={{ gap: 6 }}>
          <span className="small mute">{tr("What to buy now (for your team, not to let out)")}</span>
          {a.candidates.map((c) => {
            const l = c.listing;
            return (
              <div key={l.id} className="gitem row between" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <div style={{ minWidth: 0 }}>
                  <b>
                    <Flag cc={cityById(l.city).cc} /> {tx(l.name)}
                  </b>
                  <div className="tiny mute">
                    {tx(cityById(l.city).l)}
                    {l.area ? ` · ${tx(l.area)}` : ""} · {tr("{{n}} desks · {{m2}} m²", { n: l.desks, m2: l.m2 })} ·{" "}
                    {tr("Buy {{price}}", { price: fmtK(l.price) })}
                  </div>
                  <div className="tiny mute">
                    {tr("{{upfront}} upfront + {{monthly}}/month", { upfront: fmt$(c.upfront), monthly: fmt$(c.monthly) })}
                    {c.why ? ` · ${tx(c.why)}` : ""}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={!s.bank || !s.company || s.company.form === "sole" || s.cash < c.upfront || !c.ok}
                  title={c.why || tr("Buy this office for your team to use")}
                  onClick={() => dispatch({ t: "buyOffice", id: l.id, down: 0.4, years: 15 })}
                >
                  {tr("Buy for the team · {{v0}}", { v0: fmt$(c.upfront) })}
                </button>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="small mute" style={{ margin: 0 }}>
          {tr("No office is for sale right now: search the listings or lease space until one arrives.")}
        </p>
      )}
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <span className="tiny mute">{tr("For your team to use, not as an investment. Lease or buy on the Listings tab.")}</span>
        {onListings && (
          <button type="button" className="btn sm" onClick={onListings}>
            {tr("See office listings")}
          </button>
        )}
      </div>
    </section>
  );
}
