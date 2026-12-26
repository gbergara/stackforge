// [#311] CFO-led subsidiary portfolio review card on Company → Subsidiaries / World → Acquisitions.
import { fmt$ } from "../engine";
import { MERGE_MAX } from "../engine/acquisitions";
import { suggestedTrim, subsidiaryReview, type SubsidiaryAction, type SubsidiaryAdvice } from "../engine/subsidiaryReview";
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

function why(it: SubsidiaryAdvice): string {
  switch (it.action) {
    case "merge":
      return tr(
        "Small enough to merge in (up to {{max}} people) and healthy: its products would join your roadmap and its team your payroll. Expect lower morale and higher attrition for two years.",
        { max: MERGE_MAX },
      );
    case "keep":
      return !it.canMerge
        ? tr("Too big to merge in ({{heads}} people; limit {{max}}): keep it running as a subsidiary or sell it.", {
            heads: it.sub.heads,
            max: MERGE_MAX,
          })
        : tr("Strong passive performer: it grows well on its own; merging would add management load.");
    case "sell":
      return tr("Weak growth or thin margin: selling returns ≈{{price}} (90% of worth) and removes the drag.", {
        price: fmt$(it.sellPrice),
      });
    case "trim":
      return tr(
        "Thin margin while still growing: cutting staff can restore margin; revenue follows kept share^0.75, with severance up front.",
      );
  }
}

export function SubsidiaryReviewCard({ s }: { s: import("../engine").GameState }) {
  const review = subsidiaryReview(s);
  if (!review) return null;
  return (
    <section className="card stack" data-subsidiary-review="" aria-label={tr("Subsidiary portfolio review")}>
      <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
        <div>
          <div className="eyebrow">{tr("Company → Subsidiaries")}</div>
          <h3 style={{ margin: "2px 0 0" }}>{tr("Subsidiary portfolio review")}</h3>
          <span className="small mute">
            {tr("{{name}} · {{seat}} · {{confidence}}", {
              name: review.advisor.name,
              seat: review.seat,
              confidence: tr(review.confidence),
            })}
          </span>
        </div>
      </div>
      <div className="stack" style={{ gap: 6 }}>
        {review.items.map((it) => {
          const trim = it.action === "trim" ? suggestedTrim(s, it.sub) : null;
          return (
            <div key={it.sub.id} className="gitem stack" style={{ gap: 4 }} data-subsidiary-advice={it.sub.id}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <b>
                  {it.sub.cc && <Flag cc={it.sub.cc} />} {it.sub.name}
                </b>
                <Pill k={actionTone(it.action)}>{actionLabel(it.action)}</Pill>
              </div>
              <span className="small mute">
                {tr("{{heads}} people · {{rev}} revenue · growth {{g}} · margin {{m}} after integration · {{profit}}/month", {
                  heads: it.sub.heads,
                  rev: fmt$(it.sub.rev),
                  g: pct(it.sub.g),
                  m: pct(it.effectiveMargin),
                  profit: fmt$(Math.round(it.monthlyProfit)),
                })}
              </span>
              <span className="small">{why(it)}</span>
              <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                {it.canMerge && (
                  <button type="button" className="btn sm" onClick={() => dispatch({ t: "mergeSub", id: it.sub.id })}>
                    {tr("Merge in")}
                  </button>
                )}
                <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "sellSub", id: it.sub.id })}>
                  {tr("Sell · {{v0}}", { v0: fmt$(it.sellPrice) })}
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
                    onClick={() => dispatch({ t: "trimSub", id: it.sub.id, n: trim.n })}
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
          {review.legal
            ? tr("General Counsel {{name}}: check the local entity, transfer of undertakings and severance before merging.", {
                name: review.legal.name.split(" ")[0],
              })
            : tr("No General Counsel: the legal entity, tenure and severance checks are on you.")}
        </span>
        <span className="tiny mute">
          {review.coo
            ? tr("COO {{name}}: plan the team, office and product integration before merging.", {
                name: review.coo.name.split(" ")[0],
              })
            : tr("No COO: you would run the integration yourself.")}
        </span>
      </div>
    </section>
  );
}
