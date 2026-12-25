// [#279] CFO/Finance integration and footprint review: office cost fixes, moves and alternatives.
import { useState } from "react";
import { fmt$, shortDate } from "../engine";
import { cityById } from "../engine/data/offices";
import { CNAME } from "../engine/data/people";
import { footprintOptionsByLevel, footprintReview, type FootprintLevel, type FootprintOption } from "../engine/footprintReview";
import { tr, tx } from "../i18n";
import { openDeep, Pill } from "./kit";
import { dispatch } from "./store";
import { flagLabel } from "./RelocReview";

const levelLabel = (l: FootprintLevel) => (l === "conservative" ? tr("Cautious") : l === "balanced" ? tr("Balanced") : tr("Aggressive"));
const outcomeLabel = (st: string) =>
  st === "done"
    ? tr("Done")
    : st === "declined"
      ? tr("Declined")
      : st === "pending"
        ? tr("Waiting for permit")
        : st === "blocked"
          ? tr("Blocked")
          : st;

export function FootprintReview({ s }: { s: import("../engine").GameState }) {
  const review = footprintReview(s);
  const [level, setLevel] = useState<FootprintLevel>("balanced");
  if (!review) return null;
  const opts = footprintOptionsByLevel(review, level);
  const totalAnnual = opts.reduce((a, o) => a + Math.max(0, o.annualSaving), 0);
  const totalOne = opts.reduce((a, o) => a + o.oneTimeCost, 0);
  const office = (id?: string) => (id ? s.offices.find((o) => o.id === id) : undefined);
  const cityName = (id?: string) => (id ? tx(cityById(id).l) : "");
  const recent = (s.maHistory ?? [])
    .filter((e) => e.kind === "footprint")
    .slice(-3)
    .reverse();
  const actionLabel = (o: FootprintOption) => {
    switch (o.kind) {
      case "move":
        return tr("Ask {{name}} to move", { name: o.candidate?.name.split(" ")[0] ?? "" });
      case "leave":
        return tr("Leave");
      case "sell":
        return tr("Sell");
      case "list":
        return tr("List it");
      case "desks":
      case "growDesks":
        return tr("Adjust desks");
      case "merge":
        return tr("Move everyone");
      case "market":
        return tr("Lease it");
      case "buy":
        return tr("Buy it");
      default:
        return "";
    }
  };
  const title = (o: FootprintOption) => {
    const off = office(o.officeId),
      other = office(o.otherOfficeId);
    switch (o.kind) {
      case "leave":
        return tr("Leave {{office}} ({{city}})", { office: off?.name ?? tr("the office"), city: cityName(off?.city) });
      case "sell":
        return tr("Sell {{office}} ({{city}})", { office: off?.name ?? tr("the office"), city: cityName(off?.city) });
      case "list":
        return tr("List {{office}} for rent", { office: off?.name ?? tr("the office") });
      case "desks":
        return tr("Give back {{n}} desks at {{office}}", {
          n: (o.desks ?? 0) - (o.desksTo ?? 0),
          office: off?.name ?? tr("the office"),
        });
      case "growDesks":
        return tr("Add {{n}} desks at {{office}}", {
          n: (o.desksTo ?? 0) - (o.desks ?? 0),
          office: off?.name ?? tr("the office"),
        });
      case "merge":
        return tr("Consolidate {{from}} into {{to}}", { from: off?.name ?? "", to: other?.name ?? "" });
      case "move":
        return tr("Move {{name}} to {{city}}", {
          name: o.candidate?.name ?? "",
          city: o.candidate ? cityName(o.candidate.destCity) : "",
        });
      case "market":
        return tr("Lease cheaper {{name}} in {{city}}", {
          name: o.listingName ?? tr("office"),
          city: cityName(off?.city),
        });
      case "buy":
        return tr("Buy cheaper {{name}} in {{city}}", {
          name: o.listingName ?? tr("office"),
          city: cityName(off?.city),
        });
      case "exitBlocked":
        return tr("Close {{office}} after moving {{people}} people out", {
          office: off?.name ?? tr("the office"),
          people: o.people ?? 0,
        });
    }
  };
  const localNote = (o: FootprintOption) =>
    (o.people ?? 0) > 0 ? (
      <div className="tiny mute">
        {tr("{{n}} people still work in the same city and switch office; nobody relocates.", { n: o.people ?? 0 })}
      </div>
    ) : null;
  const detail = (o: FootprintOption) => {
    const off = office(o.officeId);
    switch (o.kind) {
      case "move": {
        const c = o.candidate;
        if (!c) return null;
        const from = c.fromCity ? tx(cityById(c.fromCity).l) : tx(CNAME[c.fromCc] ?? c.fromCc);
        return (
          <>
            <div>
              {tr("{{name}} · {{from}} → {{to}} · saves {{v0}}/month ({{v1}}/year) · one-time {{v2}} · payback ≈ {{v3}} months.", {
                name: c.name,
                from,
                to: cityName(c.destCity),
                v0: fmt$(c.savingMonth),
                v1: fmt$(c.savingYear),
                v2: fmt$(c.oneTime),
                v3: c.paybackMonths,
              })}
            </div>
            <div className="tiny mute">
              {tr("Desk needed: {{n}} · free there: {{free}} · desk cost ≈ {{cost}}/month{{lease}}", {
                n: c.deskNeeded,
                free: Math.floor(c.freeDesks),
                cost: fmt$(c.deskCost),
                lease: c.leaseTo != null ? tr(" · lease runs to day {{day}}", { day: c.leaseTo }) : "",
              })}
            </div>
            <div className="small">
              {tr("Estimated chance they say yes: {{v0}}% ({{confidence}})", {
                v0: Math.round(c.estAccept * 100),
                confidence: tr(review.confidence),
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
            {c.flags.length > 0 && <div className="tiny mute">{c.flags.map(flagLabel).join(" · ")}</div>}
          </>
        );
      }
      case "leave":
        return (
          <>
            {tr("Save {{v0}}/month ({{v1}}/year) in rent and running costs. Lease break {{v2}} · payback ≈ {{v3}} months.", {
              v0: fmt$(o.monthlySaving),
              v1: fmt$(o.annualSaving),
              v2: fmt$(o.breakFee ?? 0),
              v3: o.paybackMonths,
            })}
            {localNote(o)}
          </>
        );
      case "sell":
        return (
          <>
            {tr("Net cash after the mortgage ≈ {{v0}}; saves {{v1}}/month ({{v2}}/year) in running costs.", {
              v0: fmt$(o.cashIn ?? 0),
              v1: fmt$(o.monthlySaving),
              v2: fmt$(o.annualSaving),
            })}
            {localNote(o)}
          </>
        );
      case "list":
        return tr(
          "Empty and not HQ: running cost {{v0}}/month; ask ≈ {{v1}}/month → net saving {{v2}}/month; tenant expected in ≈ {{v3}} weeks.",
          {
            v0: fmt$(o.monthlyCost ?? 0),
            v1: fmt$(o.ask ?? 0),
            v2: fmt$(o.monthlySaving),
            v3: Math.round(o.waitWeeks ?? 0),
          },
        );
      case "desks":
        return tr("Coworking: {{v0}} desks now; giving back {{v1}} saves {{v2}}/month ({{v3}}/year).", {
          v0: o.desks ?? 0,
          v1: (o.desks ?? 0) - (o.desksTo ?? 0),
          v2: fmt$(o.monthlySaving),
          v3: fmt$(o.annualSaving),
        });
      case "growDesks":
        return tr("Pending hires need more desks: adding {{v0}} costs +{{v1}}/month ({{v2}}/year).", {
          v0: (o.desksTo ?? 0) - (o.desks ?? 0),
          v1: fmt$(-o.monthlySaving),
          v2: fmt$(-o.annualSaving),
        });
      case "merge":
        return tr(
          "Same city: move everyone across, then close or list {{from}}. Potential saving {{v0}}/month ({{v1}}/year); lease break {{v2}}.",
          {
            from: off?.name ?? tr("the office"),
            v0: fmt$(o.monthlySaving),
            v1: fmt$(o.annualSaving),
            v2: fmt$(o.breakFee ?? 0),
          },
        );
      case "market":
        return tr(
          "Step 1: lease {{name}} ({{desks}} desks, {{rent}}/month). Then move the team there and close or sell {{office}}. Saves {{v0}}/month once moved · one-time {{v1}} · payback ≈ {{v2}} months.",
          {
            name: o.listingName ?? tr("office"),
            desks: o.listingDesks ?? 0,
            rent: fmt$(o.listingRent ?? 0),
            office: off?.name ?? tr("the office"),
            v0: fmt$(o.monthlySaving),
            v1: fmt$(o.oneTimeCost),
            v2: o.paybackMonths,
          },
        );
      case "buy":
        return tr("Price {{price}}; upfront {{v0}}; saves {{v1}}/month vs {{office}}; payback ≈ {{v2}} months.", {
          price: fmt$(o.listingPrice ?? 0),
          v0: fmt$(o.oneTimeCost),
          v1: fmt$(o.monthlySaving),
          office: off?.name ?? tr("the office"),
          v2: o.paybackMonths,
        });
      case "exitBlocked":
        return tr(
          "{{free}} free desks elsewhere now. Move people first (see Move options or Leadership → relocation); leaving or selling would then save {{v0}}/month.",
          {
            free: o.freeDesks ?? 0,
            v0: fmt$(o.monthlySaving),
          },
        );
    }
  };
  const ask = (o: FootprintOption) => {
    if (o.action) dispatch({ t: "footprintReview", op: "apply", key: o.key });
  };
  return (
    <section className="card stack" style={{ gap: 10 }} data-footprint-review="">
      <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
        <div>
          <h3 style={{ margin: 0 }}>{review.integration ? tr("Integration review") : tr("Footprint review")}</h3>
          <span className="small mute">
            {tr("{{name}} ({{seat}}) · confidence: {{confidence}}", {
              name: review.advisor.name,
              seat: review.seat === "Finance team" ? tr("Finance team") : review.seat,
              confidence: tr(review.confidence),
            })}
          </span>
          {review.integration && review.integrationTarget && (
            <div className="tiny mute">{tr("Reviewing the footprint after buying {{name}}", { name: tx(review.integrationTarget) })}</div>
          )}
        </div>
        <Pill k={review.confidence === "confident" ? "good" : review.confidence === "fairly sure" ? "warn" : ""}>
          {tr("Finance review")}
        </Pill>
      </div>
      <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <span className="small mute">{tr("Variant:")}</span>
        <div className="seg" role="group" aria-label={tr("Review intensity")}>
          {(["conservative", "balanced", "aggressive"] as const).map((v) => (
            <button key={v} aria-pressed={level === v} onClick={() => setLevel(v)}>
              {levelLabel(v)}
            </button>
          ))}
        </div>
        <span className="small mute">
          {tr("{{n}} option{{v1}} · potential saving {{v2}} a year · one-time cost {{v3}}.", {
            n: opts.length,
            v1: opts.length === 1 ? "" : "s",
            v2: fmt$(totalAnnual),
            v3: fmt$(totalOne),
          })}
        </span>
      </div>
      <p className="tiny mute" style={{ margin: 0 }}>
        {tr(
          "Numbers use current rent, salaries and lease terms. Options are suggestions: nothing moves people or closes an office without your click, and relocations use the normal offer and consent flow.",
        )}
      </p>
      {opts.length === 0 && (
        <p className="small mute" style={{ margin: 0 }}>
          {tr("No options in this view: switch to Balanced or Aggressive.")}
        </p>
      )}
      <div className="stack" style={{ gap: 8 }}>
        {opts.map((o) => (
          <div key={o.key} className="gitem stack" style={{ gap: 5 }}>
            <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
              <b className="small">{title(o)}</b>
              <Pill k={o.level === "conservative" ? "good" : o.level === "balanced" ? "warn" : "bad"}>{levelLabel(o.level)}</Pill>
            </div>
            <div className="small stack" style={{ gap: 3 }}>
              {detail(o)}
            </div>
            <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
              {o.action && (
                <button
                  type="button"
                  className="btn sm primary"
                  disabled={s.cash < o.oneTimeCost}
                  title={s.cash < o.oneTimeCost ? tr("Not enough cash for this option") : undefined}
                  onClick={() => ask(o)}
                >
                  {actionLabel(o)}
                </button>
              )}
              <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "footprintReview", op: "dismiss", key: o.key })}>
                {tr("Dismiss")}
              </button>
            </div>
          </div>
        ))}
      </div>
      {recent.length > 0 && (
        <div className="stack" style={{ gap: 4 }}>
          <span className="small mute">{tr("Recent footprint decisions")}</span>
          {recent.map((e) => (
            <div key={e.id} className="tiny">
              <span className="mute">{shortDate(s, e.day)}</span> · <b>{tx(e.targetName ?? "") || tr("Office plan")}</b> ·{" "}
              <span className={e.status === "declined" || e.status === "blocked" ? "warn" : e.status === "done" ? "good" : ""}>
                {outcomeLabel(e.status ?? "")}
              </span>
              {e.acqTarget ? ` · ${tr("after buying {{name}}", { name: e.acqTarget })}` : ""}
            </div>
          ))}
        </div>
      )}
      <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
        <button type="button" className="btn sm ghost" onClick={() => openDeep("company", { company: "offices" })}>
          {tr("Open Offices")}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => openDeep("company", { company: "lead" })}>
          {tr("Open Leadership")}
        </button>
        <button type="button" className="btn sm ghost" onClick={() => dispatch({ t: "footprintReview", op: "skip" })}>
          {tr("Hide footprint reviews for 6 months")}
        </button>
      </div>
      <span className="tiny mute">
        {tr(
          "Leaving, selling or consolidating an office only appears when everyone there can stay local (no forced cross-border move); cross-border moves always go through the normal relocation offer, permit and consent rules.",
        )}
      </span>
    </section>
  );
}
