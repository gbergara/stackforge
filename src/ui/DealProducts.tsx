// [#277] Target company product list and product-detail card for deals and due diligence.
import { fmt$, fmtK, fmtN, shortDate, type GameState } from "../engine";
import type { Deal } from "../engine/acquisitions";
import type { TargetHistoryEvent, TargetMetrics, TargetProduct } from "../engine/dealProducts";
import { forSale } from "../engine/group";
import { CATS, MODELS } from "../engine/data/categories";
import { STACKS, type StackGroup } from "../engine/data/tech";
import { INDUSTRY } from "../engine/data/industries";
import { tr, tx } from "../i18n";
import { Chart, Kpi, Pill, Stars } from "./kit";

const STACK_GROUPS: [StackGroup, string][] = [
  ["backend", "Backend"],
  ["frontend", "Web frontend"],
  ["client", "Apps & platforms"],
  ["db", "Database"],
  ["host", "Hosting"],
];
const stackLabel = (g: StackGroup, v: string | null) => {
  const o = v ? STACKS[g].find((x) => x.v === v) : undefined;
  return o ? tx(o.l) : v && v !== "none" ? v : tr("none");
};

export function dealMetricSummary(m: TargetMetrics, model: TargetProduct["model"]): string {
  return model === "once"
    ? `${fmtN(m.users)} ${tr("users")} · ${tr("{{v0}}/yr", { v0: fmtK(m.revenue) })} · ${m.rating.toFixed(2)}★`
    : `${fmtN(m.users)} ${tr("users")} · ${fmtK(m.mrr)}/mo · ${m.rating.toFixed(2)}★`;
}

export function DealProductsList({ s, d, onOpen }: { s: GameState; d: Deal; onOpen: (productId: string) => void }) {
  const { items, risks } = forSale(s, d.id)!;
  const verified = !!d.dd;
  const users = items.reduce((a, t) => a + (verified ? t.actual.users : t.claimed.users), 0);
  const mrr = items.reduce((a, t) => a + (verified ? t.actual.mrr : t.claimed.mrr), 0);
  const annual = items.reduce((a, t) => a + (verified ? t.actual.revenue : t.claimed.revenue), 0);
  return (
    <div className="stack" style={{ gap: 8 }} data-deal-products="">
      <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <span className="small mute">
          {verified
            ? tr("{{n}} product{{v1}} · verified after due diligence · {{users}} users · {{mrr}}/mo · {{rev}}/yr", {
                n: items.length,
                v1: items.length === 1 ? "" : "s",
                users: fmtN(users),
                mrr: fmtK(mrr),
                rev: fmtK(annual),
              })
            : tr("{{n}} product{{v1}} · seller claims, unverified · {{users}} users · {{mrr}}/mo · {{rev}}/yr", {
                n: items.length,
                v1: items.length === 1 ? "" : "s",
                users: fmtN(users),
                mrr: fmtK(mrr),
                rev: fmtK(annual),
              })}
        </span>
        <Pill k={verified ? "good" : "warn"}>{verified ? tr("Verified") : tr("Unverified: seller claims")}</Pill>
      </div>
      <div className="grid g2">
        {items.map((t, i) => {
          const m = verified ? t.actual : t.claimed,
            overlap = s.products.filter((p) => p.cat === t.cat);
          return (
            <div className="gitem stack" style={{ gap: 4 }} key={t.id}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <b>
                  <span style={{ color: t.color }}>●</span> {tx(t.name)}
                </b>
                <Pill k={t.stage === "live" ? "good" : "info"}>{t.stage === "live" ? tr("Live") : tr("Beta")}</Pill>
              </div>
              <div className="tiny mute">
                {tr(CATS[t.cat].l)} · {tr(MODELS[t.model].l)}
                {t.industry ? ` · ${tx(INDUSTRY[t.industry].l)}` : ""} · {t.headcount} {tr("people")}
              </div>
              <div className="small">
                {dealMetricSummary(m, t.model)} · {tr("growth")} {m.growth >= 0 ? "+" : ""}
                {Math.round(m.growth * 100)}% · {tr("churn")} {(m.churn * 100).toFixed(1)}%/{tr("mo")}
              </div>
              <div className="tiny mute">
                {overlap.length
                  ? tr("Overlaps with your {{names}}", { names: overlap.map((p) => tx(p.name)).join(", ") })
                  : tr("New category for you: no overlap in your portfolio")}
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <button type="button" className="btn sm" onClick={() => onOpen(t.id)}>
                  {tr("View product")}
                </button>
                {verified && risks[i].length > 0 && (
                  <span className="tiny warn">
                    {tr("{{n}} risk{{v1}} found", { n: risks[i].length, v1: risks[i].length === 1 ? "" : "s" })}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="tiny mute">
        {tr(
          "If merged in, these exact product records join your portfolio (names, stack, features, users, MRR, rating and weekly history); about 15% of the company's revenue is services and ends with the deal.",
        )}
      </div>
    </div>
  );
}

function RiskList({ s, d, t }: { s: GameState; d: Deal; t: TargetProduct }) {
  const { items, risks: all } = forSale(s, d.id)!,
    risks = all[items.findIndex((x) => x.id === t.id)] ?? [];
  if (!risks.length) return <div className="small good">{tr("No major product red flags found in due diligence.")}</div>;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {risks.map((r) => (
        <div key={r} className="small">
          <b className="warn">
            {r === "highChurn"
              ? tr("High churn")
              : r === "buggy"
                ? tr("Too many open bugs")
                : r === "techDebt"
                  ? tr("High technical debt")
                  : r === "unstable"
                    ? tr("Unstable uptime")
                    : r === "weakSecurity"
                      ? tr("Weak security")
                      : r === "smallTeam"
                        ? tr("Small team for your size")
                        : r === "lowRating"
                          ? tr("Low rating")
                          : tr("Shrinking")}
          </b>
          {" — "}
          {r === "highChurn"
            ? tr("Monthly churn {{v0}}% is above the usual {{v1}}% for this category.", {
                v0: (t.actual.churn * 100).toFixed(1),
                v1: (CATS[t.cat].churn * 100).toFixed(1),
              })
            : r === "buggy"
              ? tr("{{v0}} open bugs: expect support load and rating pressure after the merger.", { v0: Math.round(t.actual.bugs) })
              : r === "techDebt"
                ? tr("Technical debt is {{v0}}%: refactoring or a migration will take effort.", { v0: Math.round(t.actual.debt) })
                : r === "unstable"
                  ? tr("Uptime is {{v0}}%: reliability work is needed.", { v0: (t.actual.uptime * 100).toFixed(2) })
                  : r === "weakSecurity"
                    ? tr("Security maturity is only {{v0}}%: budgets and fixes will be needed.", { v0: Math.round(t.actual.security) })
                    : r === "smallTeam"
                      ? tr("Only {{v0}} people keep this product running.", { v0: t.headcount })
                      : r === "lowRating"
                        ? tr("Verified rating is {{v0}}★, below the {{v1}}★ users usually expect.", {
                            v0: t.actual.rating.toFixed(2),
                            v1: "4.0",
                          })
                        : tr("Verified growth is {{v0}}%: the product is shrinking.", { v0: Math.round(t.actual.growth * 100) })}
        </div>
      ))}
    </div>
  );
}

/** One line of a product's history; `on` is the day the "days ago" count from (the deal, for a product you bought). */
export function HistoryEvent({ s, h, on = s.day }: { s: GameState; h: TargetHistoryEvent; on?: number }) {
  const what =
    h.kind === "launch"
      ? tr("Launched version {{version}}", { version: h.version ?? "1.0" })
      : h.kind === "release"
        ? h.feature
          ? tr("Released {{version}} with {{feature}}", { version: h.version ?? "1.0", feature: tx(h.feature) })
          : tr("Released {{version}}", { version: h.version ?? "1.0" })
        : h.kind === "pricing"
          ? tr("Changed the price (was {{price}})", { price: fmt$(h.detail ?? 0) })
          : h.kind === "team"
            ? tr("Team had {{n}} people", { n: h.detail ?? 0 })
            : h.kind === "outage"
              ? tr("Outage: about {{n}} hours down", { n: h.detail ?? 0 })
              : tr("Security review: {{n}}%", { n: h.detail ?? 0 });
  return (
    <div className="tiny">
      <span className="mute">{shortDate(s, Math.max(0, on - h.agoDays))}</span> · {what}
    </div>
  );
}

export function DealProductDetail({ s, d, t }: { s: GameState; d: Deal; t: TargetProduct }) {
  const verified = !!d.dd,
    m = verified ? t.actual : t.claimed,
    weeks = verified ? t.weeks : t.claimedWeeks;
  const own = s.products.filter((p) => p.cat === t.cat);
  const events = t.history.filter((h) => verified || (h.kind !== "outage" && h.kind !== "security"));
  const labels: [string, string] = [shortDate(s, Math.max(0, s.day - weeks[0].agoWeeks * 7)), shortDate(s, s.day)];
  return (
    <div className="stack" style={{ gap: 12 }} data-deal-product={t.id}>
      <div className="card product-head">
        <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
          <div className="who">
            <div className="picon" style={{ background: (t.color ?? "#58c4dd") + "33", color: t.color ?? "#58c4dd" }}>
              {t.name[0]}
            </div>
            <div>
              <h2>
                {tx(t.name)} <span className="num mute small">{verified ? tr("verified") : tr("seller claims")}</span>
              </h2>
              <p className="mute small">
                {tx(d.name)} · {tr(CATS[t.cat].l)} · {tr(MODELS[t.model].l)} · {t.headcount} {tr("people")}
                {t.industry ? ` · ${tx(INDUSTRY[t.industry].l)}` : ""}
              </p>
            </div>
          </div>
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <Pill k={t.stage === "live" ? "good" : "info"}>{t.stage === "live" ? tr("Live") : tr("Beta")}</Pill>
            <Pill k={verified ? "good" : "warn"}>{verified ? tr("Verified after due diligence") : tr("Unverified: seller claims")}</Pill>
          </div>
        </div>
        {!verified && (
          <p className="small warn" style={{ marginBottom: 0 }}>
            {tr(
              "These are the seller's public claims. Pay for due diligence on this company to verify the product's users, revenue, rating, bugs, uptime and security (and reveal its risks).",
            )}
          </p>
        )}
      </div>

      <section className="card stack" style={{ gap: 8 }}>
        <div className="cardh">
          <h3>{tr("Product summary")}</h3>
          <span className="small mute">
            {verified ? tr("Verified numbers") : tr("Claimed numbers")} · {m.featuresDone} {tr("features done")} · {m.backlog}{" "}
            {tr("in backlog")}
          </span>
        </div>
        <div className="kpis">
          <Kpi l={tr("Users")} v={fmtN(m.users)} sub={tr("{{v0}} paying", { v0: fmtN(m.paying) })} />
          <Kpi
            l={t.model === "once" ? tr("Licence revenue") : tr("MRR")}
            v={t.model === "once" ? fmtK(m.revenue) + "/yr" : fmtK(m.mrr) + "/mo"}
            sub={tr("{{v0}} a year", { v0: fmtK(m.revenue) })}
          />
          <Kpi
            l={tr("Growth")}
            v={`${m.growth >= 0 ? "+" : ""}${Math.round(m.growth * 100)}%`}
            sub={tr("a year")}
            c={m.growth >= 0 ? "var(--good)" : "var(--bad)"}
          />
          <Kpi l={tr("Rating")} v={m.rating.toFixed(2) + "★"} sub={verified ? tr("verified") : tr("claimed")} />
          <Kpi
            l={tr("Churn")}
            v={`${(m.churn * 100).toFixed(1)}%`}
            sub={tr("a month · category {{v0}}%", { v0: (CATS[t.cat].churn * 100).toFixed(1) })}
            c={m.churn > CATS[t.cat].churn * 1.4 ? "var(--bad)" : undefined}
          />
        </div>
      </section>

      <div className="grid g2">
        <section className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Pricing")}</h3>
          <div className="kv">
            <span>{tr("Price")}</span>
            <b>{fmt$(m.price)}</b>
          </div>
          <div className="kv">
            <span>{tr("Business model")}</span>
            <b>{tr(MODELS[t.model].l)}</b>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            {tr(MODELS[t.model].note)}
          </p>
          <div className="kv">
            <span>{tr("Customers who pay")}</span>
            <b>{fmtN(m.paying)}</b>
          </div>
          <div className="kv">
            <span>{tr("Annual product revenue")}</span>
            <b>{fmt$(Math.round(m.revenue))}</b>
          </div>
        </section>

        <section className="card stack" style={{ gap: 8 }}>
          <h3>{tr("Tech, quality & reliability")}</h3>
          <div className="stack" style={{ gap: 3 }}>
            {STACK_GROUPS.map(([g, l]) => (
              <div className="kv" key={g}>
                <span>{tr(l)}</span>
                <b>{stackLabel(g, t.stack[g])}</b>
              </div>
            ))}
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            <span>
              {tr("Stack quality")} <b>{Math.round(m.stackQuality)}/100</b>
            </span>
            <span className={m.bugs >= 10 ? "warn" : ""}>
              {tr("Open bugs")} <b>{Math.round(m.bugs)}</b>
            </span>
            <span className={m.debt >= 28 ? "warn" : ""}>
              {tr("Tech debt")} <b>{Math.round(m.debt)}%</b>
            </span>
          </div>
          <div className="row small" style={{ gap: 14, flexWrap: "wrap" }}>
            <span className={m.uptime < 0.995 ? "warn" : ""}>
              {tr("Uptime")} <b>{(m.uptime * 100).toFixed(2)}%</b>
            </span>
            <span className={m.security < 55 ? "warn" : ""}>
              {tr("Security maturity")} <b>{Math.round(m.security)}%</b>
            </span>
            <span>
              {tr("Rating")} <Stars r={m.rating} />
            </span>
          </div>
        </section>
      </div>

      <div className="grid g2">
        <section className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Features and backlog")}</h3>
          <div className="small">
            <b>{tr("Shipped ({{n}})", { n: t.features.filter((f) => f.status === "done").length })}</b>
            <div className="row" style={{ gap: 4, flexWrap: "wrap", marginTop: 3 }}>
              {t.features
                .filter((f) => f.status === "done")
                .map((f) => (
                  <span className="pill ghost" key={f.name}>
                    {tx(f.name)}
                  </span>
                ))}
            </div>
          </div>
          <div className="small">
            <b>{tr("Backlog ({{n}})", { n: t.features.filter((f) => f.status === "todo").length })}</b>
            <div className="row" style={{ gap: 4, flexWrap: "wrap", marginTop: 3 }}>
              {t.features
                .filter((f) => f.status === "todo")
                .map((f) => (
                  <span className="pill ghost" key={f.name}>
                    {tx(f.name)} · {f.votes}★
                  </span>
                ))}
            </div>
          </div>
          <div className="tiny muted">
            {tr("{{n}} people work on this product now; after the merger they can be moved to other work.", { n: t.headcount })}
          </div>
        </section>

        <section className="card stack" style={{ gap: 6 }}>
          <h3>{tr("History and changelog")}</h3>
          <Chart
            label={tr("Claimed or verified {{metric}} history for {{name}}", {
              metric: t.model === "once" ? tr("users") : tr("MRR"),
              name: tx(t.name),
            })}
            labels={labels}
            series={[
              t.model === "once"
                ? { v: weeks.map((w) => w.users), c: "var(--info)", name: tr("Users"), area: true }
                : { v: weeks.map((w) => w.mrr), c: "var(--good)", name: "MRR", area: true },
            ]}
            fmt={(v) => (t.model === "once" ? fmtN(v) : fmtK(v))}
          />
          <div className="stack" style={{ gap: 2 }}>
            {events.slice(0, 6).map((h, i) => (
              <HistoryEvent key={`${h.kind}-${h.agoDays}-${i}`} s={s} h={h} />
            ))}
          </div>
        </section>
      </div>

      <div className="grid g2">
        <section className="card stack" style={{ gap: 6 }}>
          <h3>{tr("Compare with your portfolio")}</h3>
          <div className="tiny muted">
            {tr("Category: {{cat}} · your products in it: {{n}}", { cat: tr(CATS[t.cat].l), n: own.length })}
          </div>
          {own.length ? (
            <table className="table">
              <thead>
                <tr>
                  <th>{tr("Product")}</th>
                  <th className="r">{tr("Users")}</th>
                  <th className="r">{tr("MRR")}</th>
                  <th className="r">{tr("Rating")}</th>
                </tr>
              </thead>
              <tbody>
                {own.slice(0, 4).map((p) => (
                  <tr key={p.id}>
                    <td>{tx(p.name)}</td>
                    <td className="r num">{fmtN(p.users)}</td>
                    <td className="r num">{p.model === "once" ? "—" : fmtK(p.mrr)}</td>
                    <td className="r num">{p.rating.toFixed(2)}★</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <b>
                      {tx(t.name)} <span className="mute">({verified ? tr("target, verified") : tr("target, claimed")})</span>
                    </b>
                  </td>
                  <td className="r num">{fmtN(m.users)}</td>
                  <td className="r num">{t.model === "once" ? "—" : fmtK(m.mrr)}</td>
                  <td className="r num">{m.rating.toFixed(2)}★</td>
                </tr>
              </tbody>
            </table>
          ) : (
            <div className="small">{tr("No overlap: this would open a new category for you.")}</div>
          )}
        </section>

        <section className="card stack" style={{ gap: 6 }}>
          <h3>{verified ? tr("Verified risks") : tr("Risks hidden until due diligence")}</h3>
          {verified ? (
            <RiskList s={s} d={d} t={t} />
          ) : (
            <div className="small muted">
              {tr(
                "Bugs, technical debt, real churn, uptime and security are unverified. Pay due diligence on the deal to reveal them before buying.",
              )}
            </div>
          )}
          {verified && (
            <div className="tiny muted">
              {tr(
                "After a merger this product keeps its name, stack, features, users, MRR, rating and weekly history; claimed figures do not transfer.",
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
