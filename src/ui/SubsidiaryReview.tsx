// [#311] CFO-led subsidiary portfolio review card on Company → Subsidiaries / World → Acquisitions.
import { fmt$ } from "../engine";
import type { Sub } from "../engine/acquisitions";
import { companies, ownedOf, type Owned, type SubsidiaryAction } from "../engine/group";
import { dispatch } from "./store";
import { tr } from "../i18n";
import { Pill } from "./kit";
import { Flag } from "./face";

const pct = (n: number) => `${n < 0 ? "−" : ""}${Math.abs(Math.round(n * 100))}%`;

function actionLabel(a: SubsidiaryAction): string {
  return a === "merge" ? tr("Merge in") : a === "keep" ? tr("Keep as a subsidiary") : a === "sell" ? tr("Sell") : tr("Trim staff");
}

function actionTone(a: SubsidiaryAction): string {
  return a === "sell" ? "warn" : a === "trim" ? "warn" : a === "merge" ? "good" : "info";
}

function why(it: Owned, x: Sub, max: number): string {
  switch (it.action) {
    case "merge":
      return tr(
        "Small enough to merge in (up to {{max}} people) and healthy: its products would join your roadmap and its team your payroll. Expect lower morale and higher attrition for two years.",
        { max },
      );
    case "keep":
      return !it.canMerge
        ? tr("Too big to merge in ({{heads}} people; limit {{max}}): keep it running as a subsidiary or sell it.", {
            heads: x.heads,
            max,
          })
        : tr("Strong passive performer: it grows well on its own; merging would add management load.");
    case "sell":
      return tr("Weak growth or thin margin: selling returns ≈{{price}} (90% of worth) and removes the drag.", {
        price: fmt$(it.price),
      });
    case "trim":
      return tr(
        "Thin margin while still growing: cutting staff can restore margin; revenue follows kept share^0.75, with severance up front.",
      );
  }
}

export function SubsidiaryReviewCard({ s }: { s: import("../engine").GameState }) {
  const { review, mergeMax } = companies(s);
  if (!review) return null;
  const who = (id: string | null) => s.people.find((p) => p.id === id),
    legal = who(review.legal),
    coo = who(review.coo);
  return (
    <section className="card stack" data-subsidiary-review="" aria-label={tr("Subsidiary portfolio review")}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <div className="eyebrow">{tr("Company → Subsidiaries")}</div>
          <h3 style={{ margin: "2px 0 0" }}>{tr("Subsidiary portfolio review")}</h3>
          <span className="small mute">
            {tr("{{name}} · {{seat}} · {{confidence}}", {
              name: who(review.advisor)!.name,
              seat: review.seat,
              confidence: tr(review.confidence),
            })}
          </span>
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        {review.items.map((id) => {
          const it = ownedOf(s, id),
            x = s.subs!.find((v) => v.id === id)!,
            trim = it.action === "trim" ? it.trim : null;
          return (
            <div key={x.id} className="gitem stack" style={{ gap: 4 }} data-subsidiary-advice={x.id}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <b>
                  {x.cc && <Flag cc={x.cc} />} {x.name}
                </b>
                <Pill k={actionTone(it.action)}>{actionLabel(it.action)}</Pill>
              </div>
              <span className="small mute">
                {tr("{{heads}} people · {{rev}} revenue · growth {{g}} · margin {{m}} after integration · {{profit}}/month", {
                  heads: x.heads,
                  rev: fmt$(x.rev),
                  g: pct(x.g),
                  m: pct(it.margin),
                  profit: fmt$(Math.round(it.monthlyProfit)),
                })}
              </span>
              <span className="small">{why(it, x, mergeMax)}</span>
              <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {it.canMerge && (
                  <button type="button" className="btn sm" onClick={() => dispatch({ t: "mergeSub", id: x.id })}>
                    {tr("Merge in")}
                  </button>
                )}
                <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "sellSub", id: x.id })}>
                  {tr("Sell · {{v0}}", { v0: fmt$(it.price) })}
                </button>
                {trim && trim.n > 0 && (
                  <button
                    type="button"
                    className="btn sm ghost"
                    disabled={s.cash < trim.cost}
                    title={tr("Revenue {{rev}} a year, margin {{m}} after the cut.", {
                      rev: fmt$(Math.round(trim.rev)),
                      m: pct(trim.margin),
                    })}
                    onClick={() => dispatch({ t: "trimSub", id: x.id, n: trim.n })}
                  >
                    {tr("Let {{n}} go · {{v0}} severance", { n: trim.n, v0: fmt$(trim.cost) })}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <div className="stack" style={{ gap: 2 }}>
        <span className="tiny mute">
          {legal
            ? tr("General Counsel {{name}}: check the local entity, transfer of undertakings and severance before merging.", {
                name: legal.name.split(" ")[0],
              })
            : tr("No General Counsel: the legal entity, tenure and severance checks are on you.")}
        </span>
        <span className="tiny mute">
          {coo
            ? tr("COO {{name}}: plan the team, office and product integration before merging.", {
                name: coo.name.split(" ")[0],
              })
            : tr("No COO: you would run the integration yourself.")}
        </span>
      </div>
    </section>
  );
}
