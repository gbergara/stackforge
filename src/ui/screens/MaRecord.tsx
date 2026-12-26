// [#276] Company → Mergers & acquisitions: the permanent record of every acquisition, merger, sale and closure.
import { fmt$, fmtN, shortDate, year, type GameState } from "../../engine";
import { maDeals, type MaDeal, type MaRationale } from "../../engine/maHistory";
import { cityById } from "../../engine/data/offices";
import { CNAME } from "../../engine/data/people";
import { CATS } from "../../engine/data/categories";
import { STACKS, type StackGroup } from "../../engine/data/tech";
import { tr, tx } from "../../i18n";
import { Flag, openPerson } from "../face";
import { Pill, openDeep } from "../kit";

function rationaleLabel(r?: MaRationale): string {
  switch (r) {
    case "growth":
      return tr("Growth: its market is expanding fast.");
    case "market":
      return tr("New market: a category you didn't cover.");
    case "turnaround":
      return tr("Turnaround: fix margins and costs.");
    case "products":
      return tr("More products for your customers.");
    case "expansion":
      return tr("Expansion: more scale in your existing markets.");
    default:
      return tr("Strategic acquisition.");
  }
}
function statusLabel(st: MaDeal["status"]): string {
  return st === "subsidiary"
    ? tr("Running as a subsidiary")
    : st === "integrated"
      ? tr("Integrated into your products")
      : st === "sold"
        ? tr("Sold")
        : tr("Closed");
}
function eventText(s: GameState, e: MaDeal["events"][number]): string {
  const company = s.company?.name ?? tr("the company");
  if (e.kind === "bought") return tr("Bought for {{price}}", { price: fmt$(e.price ?? 0) });
  if (e.kind === "merged") return tr("Merged into {{company}}", { company });
  if (e.kind === "sold") return tr("Sold for {{price}}", { price: fmt$(e.price ?? 0) });
  if (e.kind === "closed") return tr("Wound up");
  return "";
}
export function MaRecord({ s }: { s: GameState }) {
  const deals = maDeals(s);
  if (!deals.length)
    return (
      <div className="card empty stack" style={{ gap: 6, alignItems: "flex-start" }}>
        <b>{tr("No acquisitions yet")}</b>
        <span className="small mute">
          {tr("Buy a company in World → Buy companies. Every purchase, merger, sale or closure will be recorded here.")}
        </span>
        <button type="button" className="btn sm" onClick={() => openDeep("world", { world: "buy" })}>
          {tr("Companies for sale")}
        </button>
      </div>
    );
  return (
    <div className="stack" style={{ gap: 12 }} data-ma-record="">
      <p className="small mute" style={{ margin: 0 }}>
        {tr("Every company you bought, merged in, sold or wound up, with its products, people, team, office and what happened to them.")}
      </p>
      {deals.map((d) => {
        const evs = d.events.filter((e) => e.kind !== "footprint");
        const people = d.employeeIds.map((id) => s.people.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
        const peopleN = people.length || evs.find((e) => e.heads != null)?.heads || 0;
        const office = d.officeId ? s.offices.find((o) => o.id === d.officeId) : undefined;
        const shownProducts = d.productIds.map((id) => s.products.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
        const knownNames = new Set(shownProducts.map((p) => p.name));
        const otherNames = d.productNames.filter((n) => !knownNames.has(n));
        const totalProducts = Math.max(d.productCount, shownProducts.length + otherNames.length);
        const hiddenProducts = Math.max(0, totalProducts - shownProducts.length - otherNames.length);
        return (
          <article key={d.key} className="card stack" style={{ gap: 10 }} data-ma-deal={d.key}>
            <div className="row between" style={{ gap: 10, flexWrap: "wrap", alignItems: "flex-start" }}>
              <div>
                <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "baseline" }}>
                  {d.targetCc && <Flag cc={d.targetCc} />}
                  <h3 style={{ margin: 0 }}>{tx(d.targetName) || tr("Acquired company")}</h3>
                  <Pill k={d.status === "subsidiary" || d.status === "integrated" ? "good" : d.status === "sold" ? "warn" : ""}>
                    {statusLabel(d.status)}
                  </Pill>
                </div>
                <div className="small mute">
                  {d.what && <>{tx(d.what)} · </>}
                  {d.targetCity
                    ? `${tx(cityById(d.targetCity)?.l ?? d.targetCity)}${d.targetCc ? `, ${tx(CNAME[d.targetCc] ?? d.targetCc)}` : ""}`
                    : d.targetCc
                      ? tx(CNAME[d.targetCc] ?? d.targetCc)
                      : ""}
                  {d.founded != null ? ` · ${tr("founded {{yr}}", { yr: year(s, d.founded) })}` : ""}
                </div>
              </div>
              <div className="r small stack" style={{ gap: 2, textAlign: "right" }}>
                <span>
                  {tr("Deal day")}{" "}
                  <b>
                    {shortDate(s, d.day)} {year(s, d.day)}
                  </b>
                </span>
                {d.price != null && (
                  <span>
                    {tr("Acquisition price")} <b>{fmt$(d.price)}</b>
                  </span>
                )}
                <span>
                  {tr("Buyer")} <b>{tx(d.buyer ?? s.company?.name ?? "")}</b>
                </span>
              </div>
            </div>
            <div className="small">
              <b>{tr("Strategic rationale:")}</b> {rationaleLabel(d.rationale)}
            </div>
            <div className="grid g2" style={{ gap: 10 }}>
              <section className="stack" style={{ gap: 5 }}>
                <div className="eyebrow">{tr("Products ({{n}})", { n: totalProducts })}</div>
                {shownProducts.map((p) => (
                  <div key={p.id} className="gitem stack" style={{ gap: 3 }}>
                    <div className="row between" style={{ gap: 6, flexWrap: "wrap" }}>
                      <b>{tx(p.name)}</b>
                      <span className="tiny mute">
                        {tr(CATS[p.cat].l)} · {p.rating.toFixed(2)}★ · {p.model === "once" ? tr("no subscription") : `${fmt$(p.mrr)}/mo`} ·{" "}
                        {fmtN(p.users)} {tr("users")}
                      </span>
                    </div>
                    <div className="tiny mute">
                      {tr("Tech")}:{" "}
                      {(["backend", "frontend", "client", "db", "host"] as StackGroup[])
                        .map((g) => tx(STACKS[g].find((o) => o.v === p.stack[g])?.short))
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                    <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                      <button type="button" className="btn sm" onClick={() => openDeep("products", {}, p.id)}>
                        {tr("Open product")}
                      </button>
                      {p.acqFrom && <span className="tiny mute">{tr("Came from {{name}}", { name: tx(p.acqFrom) })}</span>}
                    </div>
                  </div>
                ))}
                {otherNames.map((n) => (
                  <div key={n} className="small">
                    <b>{tx(n)}</b>{" "}
                    <span className="mute">
                      ·{" "}
                      {d.status === "integrated"
                        ? tr("no longer in your portfolio (sold or shut down)")
                        : d.status === "subsidiary"
                          ? tr("still at the subsidiary")
                          : d.status === "sold"
                            ? tr("sold with the company")
                            : tr("closed with the company")}
                    </span>
                  </div>
                ))}
                {hiddenProducts > 0 && <div className="tiny mute">{tr("and {{n}} more products", { n: hiddenProducts })}</div>}
                {!shownProducts.length && !otherNames.length && !hiddenProducts && (
                  <div className="small mute">{tr("No product details recorded (older save).")}</div>
                )}
              </section>
              <section className="stack" style={{ gap: 5 }}>
                <div className="eyebrow">
                  {tr("Team and people")}
                  {d.teamName ? ` · ${tx(d.teamName)}` : ""}
                </div>
                <div className="small">
                  {peopleN > 0
                    ? tr("{{n}} people joined with this company", { n: peopleN })
                    : tr("No people recorded (services-only or older save).")}
                </div>
                {people.length > 0 && (
                  <div className="row" style={{ gap: 5, flexWrap: "wrap" }}>
                    {people.slice(0, 12).map((p) => (
                      <button key={p.id} type="button" className="btn sm ghost" onClick={() => openPerson(p.id)}>
                        {tx(p.name)}
                      </button>
                    ))}
                    {people.length > 12 && <span className="tiny mute">{tr("and {{n}} more", { n: people.length - 12 })}</span>}
                  </div>
                )}
                {office && (
                  <div className="tiny mute">
                    {tr("Office: {{name}}", { name: office.name })}{" "}
                    <button type="button" className="alink" onClick={() => openDeep("company", { company: "offices" })}>
                      {tr("Open Offices")}
                    </button>
                  </div>
                )}
              </section>
            </div>
            <section className="stack" style={{ gap: 4 }}>
              <div className="eyebrow">{tr("Timeline")}</div>
              {evs.map((e) => (
                <div key={e.id} className="row small" style={{ gap: 8, alignItems: "baseline" }}>
                  <span className="num dim" style={{ width: 100, flex: "none" }}>
                    {shortDate(s, e.day)} {year(s, e.day)}
                  </span>
                  <span>
                    {e.kind === "merged" ? tx(e.targetName ?? "") + " · " : ""}
                    {eventText(s, e)}
                  </span>
                </div>
              ))}
            </section>
          </article>
        );
      })}
    </div>
  );
}
