// [#280] The C-level relocation review card: who to move to a cheaper country, why, costs, risks and actions.
import { useState } from "react";
import { fmt$ } from "../engine";
import { cityById } from "../engine/data/offices";
import { CNAME, roleOf } from "../engine/data/people";
import { relocationReview, type RelocFlag, type RelocRisk } from "../engine/relocationReview";
import { tr, tx } from "../i18n";
import { openDeep, Pill } from "./kit";
import { dispatch } from "./store";
import { openPerson } from "./face";

export function flagLabel(f: RelocFlag): string {
  switch (f) {
    case "strongRoots":
      return tr("Strong roots where they live");
    case "leavingHome":
      return tr("Leaving their own country: harder to say yes");
    case "goingHome":
      return tr("Moving back home: easier to say yes");
    case "language":
      return tr("Different working language: check integration");
    case "localRole":
      return tr("Local clients or local rules: moving may hurt this role");
    case "clientWork":
      return tr("Client-facing team: check client obligations before moving");
    case "lowMorale":
      return tr("Low morale: more likely to refuse");
    case "lastDesk":
      return tr("Uses the last free desk in that office");
    case "underusedOrigin":
      return tr("Frees a desk in a little-used office");
    case "contractor":
      return tr("Contractor/EOR: check the local contract");
    case "permit":
      return tr("Needs a work permit");
    case "highOdds":
      return tr("Likely to say yes");
    case "lowOdds":
      return tr("Could refuse: low odds");
    case "flightRisk":
      return tr("At risk of leaving: move or fix retention");
    case "leaseSoon":
      return tr("Destination lease ends within six months");
  }
}
const riskLabel = (r: RelocRisk) => (r === "low" ? tr("Low risk") : r === "medium" ? tr("Medium risk") : tr("High risk"));

export function RelocReview({ s }: { s: import("../engine").GameState }) {
  const review = relocationReview(s);
  const [off, setOff] = useState<Record<string, boolean>>({});
  if (!review) return null;
  const key = (pid: string, officeId: string) => `${pid}|${officeId}`;
  const selected = review.candidates.filter((c) => !off[key(c.pid, c.officeId)]);
  const askSelected = () => {
    for (const c of selected) dispatch({ t: "relocate", id: c.pid, office: c.officeId, salary: c.offer });
  };
  return (
    <section className="card stack" style={{ gap: 10 }} data-relocation-review="">
      <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: 0 }}>{tr("Relocation review")}</h3>
          <span className="small mute">
            {tr("{{name}} ({{seat}}) · confidence: {{confidence}}", {
              name: review.advisor.name,
              seat: review.seat,
              confidence: tr(review.confidence),
            })}
          </span>
        </div>
        <Pill k={review.confidence === "confident" ? "good" : review.confidence === "fairly sure" ? "warn" : ""}>
          {tr("Quarterly review")}
        </Pill>
      </div>
      <p className="small" style={{ margin: 0 }}>
        {tr("Suggested moves: {{n}} · saving {{v1}} a year if all accepted · one-time cost {{v2}} · payback ≈ {{v3}} months.", {
          n: review.candidates.length,
          v1: fmt$(review.totalSavingYear),
          v2: fmt$(review.totalOneTime),
          v3: review.totalPaybackMonths,
        })}
      </p>
      <p className="tiny mute" style={{ margin: 0 }}>
        {tr(
          "New salary keeps the same position against the local market where they are now; costs are the relocation package plus permit fees. Acceptance is an estimate: the advisor's skill sets how sharp the read is.",
        )}
      </p>
      <div className="stack" style={{ gap: 8 }}>
        {review.candidates.map((c) => {
          const k = key(c.pid, c.officeId),
            on = !off[k],
            from = c.fromCity ? tx(cityById(c.fromCity).l) : tx(CNAME[c.fromCc] ?? c.fromCc),
            to = tx(cityById(c.destCity).l);
          return (
            <div key={k} className="gitem stack" style={{ gap: 6 }}>
              <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
                <div className="row" style={{ gap: 6 }}>
                  <input
                    type="checkbox"
                    checked={on}
                    aria-label={tr("Select {{name}} for relocation", { name: c.name })}
                    onChange={(e) => setOff((x) => ({ ...x, [k]: !e.target.checked }))}
                  />
                  <span>
                    <button type="button" className="linkbtn" onClick={() => openPerson(c.pid)}>
                      <b>{tx(c.name)}</b>
                    </button>{" "}
                    <span className="mute small">
                      {roleOf(c.role).l} · {from} → {to}
                    </span>
                  </span>
                </div>
                <Pill k={c.risk === "low" ? "good" : c.risk === "medium" ? "warn" : "bad"}>{riskLabel(c.risk)}</Pill>
              </div>
              <div className="small">
                {tr("Now {{v0}}/month (local market {{v1}}) → {{v2}}/month (market there {{v3}}).", {
                  v0: fmt$(c.salary),
                  v1: fmt$(c.marketNow),
                  v2: fmt$(c.offer),
                  v3: fmt$(c.marketThere),
                })}
              </div>
              <div className="small">
                {tr("Saves {{v0}}/month ({{v1}}/year) · one-time cost {{v2}} · payback ≈ {{v3}} months.", {
                  v0: fmt$(c.savingMonth),
                  v1: fmt$(c.savingYear),
                  v2: fmt$(c.oneTime),
                  v3: c.paybackMonths,
                })}
              </div>
              <div className="tiny mute">
                {tr("Free desk in {{office}}: {{n}} available · desk cost already ≈ {{v0}}/month{{v1}}.", {
                  office: tx(cityById(c.destCity).l),
                  n: Math.floor(c.freeDesks),
                  v0: fmt$(c.deskCost),
                  v1: c.leaseTo != null ? tr(" · lease runs to day {{day}}", { day: c.leaseTo }) : "",
                })}
              </div>
              {c.permit && (
                <div className="small warn">
                  {tr("Work permit: {{route}}, about {{days}} days, {{fee}}, {{refused}}% refused. The move waits for it.", {
                    route: tr(c.permit.route),
                    days: c.permit.days,
                    fee: fmt$(c.permit.fee),
                    refused: Math.round(c.permit.refuse * 100),
                  })}
                </div>
              )}
              <div className="small row" style={{ gap: 8, flexWrap: "wrap" }}>
                <span>
                  {tr("Estimated chance they say yes: {{v0}}% ({{confidence}})", {
                    v0: Math.round(c.estAccept * 100),
                    confidence: tr(review.confidence),
                  })}
                </span>
                {c.flags.length > 0 && <span className="mute">· {c.flags.map(flagLabel).join(" · ")}</span>}
              </div>
              <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={s.cash < c.oneTime}
                  title={s.cash < c.oneTime ? tr("Not enough cash for the one-time cost") : undefined}
                  onClick={() => dispatch({ t: "relocate", id: c.pid, office: c.officeId, salary: c.offer })}
                >
                  {tr("Ask {{name}} to move", { name: c.name.split(" ")[0] })}
                </button>
                <button
                  type="button"
                  className="btn sm ghost"
                  onClick={() => dispatch({ t: "relocReview", op: "dismiss", id: c.pid, office: c.officeId })}
                >
                  {tr("Dismiss")}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button type="button" className="btn sm" disabled={!selected.length} onClick={askSelected}>
          {tr("Ask selected moves ({{n}})", { n: selected.length })}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => openDeep("company", { company: "offices" })}>
          {tr("Move a whole team or compare offices")}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => openDeep("finance", { finance: "bud" })}>
          {tr("Compare budget cuts")}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "relocReview", op: "skip" })}>
          {tr("Hide relocation reviews for 6 months")}
        </button>
      </div>
      <span className="tiny mute">
        {tr(
          "Asking uses the normal relocation offer: they can accept or refuse, and their pay only changes if they accept. Dismissed moves are not suggested again for a year.",
        )}
      </span>
    </section>
  );
}
