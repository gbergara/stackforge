// [#20] Products → Rating & tech: the data protection law in force, the breach risk and past breaches.
import { tr } from "../i18n";
import { fmt$, fmtN, shortDate, type GameState } from "../engine";
import { year } from "../engine/core";
import { breachFine, monthlyBreach, privacyLaw } from "../engine/privacy";

export function PrivacyCard({ s }: { s: GameState }) {
  const law = privacyLaw(s),
    big = s.products.some((p) => p.stage !== "dev" && p.users >= 10000),
    list = (s.breaches ?? []).slice(-5).reverse();
  const lawText =
    law === "gdpr"
      ? tr("GDPR: a breach must be reported to the AEPD within 72 hours; fines up to 2% of turnover (4% for the worst cases).")
      : law === "none"
        ? tr("No data protection fine applies to your company yet: a breach costs the response and lost customers, but no fine.")
        : tr("Spain's LOPD: keeping personal data without proper security is a serious infringement, fined from {{v0}}.", {
            v0: fmt$(breachFine(s)),
          });
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Data protection")}</h3>
      <p className="small">{lawText}</p>
      <p className="small mute">
        {big
          ? tr("With 10,000 users or more, a breach has about a {{v0}}% chance each month.", { v0: (monthlyBreach * 100).toFixed(1) })
          : tr("The breach risk counts from 10,000 users on one product (the study's threshold); none of yours is there yet.")}
      </p>
      {list.map((b) => (
        <div key={`${b.d}-${b.prod}`} className="row between small">
          <span>
            <span className="dim">
              {shortDate(s, b.d)} {year(s, b.d)}
            </span>{" "}
            {tr("{{name}}: {{v0}} records", { name: b.prod, v0: fmtN(b.records) })}
          </span>
          <span className="num bad">{fmt$(b.cost + b.fine)}</span>
        </div>
      ))}
    </div>
  );
}
