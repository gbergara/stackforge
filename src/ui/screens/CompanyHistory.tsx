import { dateStr } from "../../engine/core";
import { fmt$, type GameState } from "../../engine";
import { tr } from "../../i18n";

export function CompanyHistory({ s }: { s: GameState }) {
  const past = s.pastCos ?? [];
  const last = past.at(-1);
  if (!last) return null;
  return (
    <div className="card stack small" data-company-history="">
      <b>{s.company ? tr("Current company · {{name}}", { name: s.company.name }) : tr("Current freelance work")}</b>
      <span className="mute">
        {tr(
          "Job counts and closed statements reset on liquidation. The month containing {{date}} can include activity from both periods.",
          { date: dateStr(s, last.closed) },
        )}
      </span>
      <details>
        <summary>{tr("Career history · closed companies ({{n}})", { n: past.length })}</summary>
        {past
          .slice()
          .reverse()
          .map((c) => (
            <div key={c.closed + "-" + c.name} className="stack" style={{ marginTop: 10 }}>
              <b>{tr("{{name}} · closed {{date}}", { name: c.name, date: dateStr(s, c.closed) })}</b>
              {c.clientWork ? (
                <span>
                  {tr("{{jobs}} delivered · {{on}} on time · {{late}} late · {{cancelled}} cancelled · {{paid}} collected from clients", {
                    jobs: c.gigsDone ?? c.clientWork.gigs,
                    on: c.clientWork.onTime,
                    late: c.clientWork.late,
                    cancelled: c.clientWork.cancelled,
                    paid: fmt$(c.clientWork.paid),
                  })}
                </span>
              ) : (
                tr("No client totals saved.")
              )}
              {c.monthly?.length ? (
                <span>
                  {tr("Saved statements · {{from}} to {{to}} · revenue {{rev}} · costs {{cost}}", {
                    from: c.monthly[0].label,
                    to: c.monthly[c.monthly.length - 1].label,
                    rev: fmt$(c.monthly.reduce((n, m) => n + m.rev, 0)),
                    cost: fmt$(c.monthly.reduce((n, m) => n + m.cost, 0)),
                  })}
                </span>
              ) : (
                tr("No closed statements saved.")
              )}
            </div>
          ))}
      </details>
    </div>
  );
}
