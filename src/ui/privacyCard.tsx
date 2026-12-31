// [#20] Products → Security: the data protection law in force, the breach risk and past breaches.
import { tr } from "../i18n";
import { fmt$, fmtN, shortDate, type GameState } from "../engine";
import { year } from "../engine/core";
import { privacy } from "../engine/privacy";
import { reliability } from "../engine/reliability";
import type { Product } from "../engine/types";
import { Bar } from "./kit";

export function PrivacyCard({ s }: { s: GameState }) {
  const { law, fine, chance } = privacy(s),
    big = s.products.some((p) => p.stage !== "dev" && p.users >= 10000),
    list = (s.breaches ?? []).slice(-5).reverse();
  const lawText =
    law === "gdpr"
      ? tr(
          "GDPR: a breach must be reported to the data protection authority within 72 hours; fines up to 2% of turnover (4% for the worst cases).",
        )
      : law === "none"
        ? tr("No data protection fine applies to your company yet: a breach costs the response and lost customers, but no fine.")
        : tr("Spain's LOPD: keeping personal data without proper security is a serious infringement, fined from {{v0}}.", {
            v0: fmt$(fine),
          });
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Data protection")}</h3>
      <p className="small">{lawText}</p>
      <p className="small mute">
        {big
          ? tr("With 10,000 users or more, a breach has about a {{v0}}% chance each month.", { v0: (chance * 100).toFixed(1) })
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

/** [#130] How secure a product is: security maturity, what a breach would cost and take, and who does the work. */
export function SecurityCard({ s, p }: { s: GameState; p: Product }) {
  const { security: m, contain } = reliability(s, p),
    who = [
      ...new Set(
        s.people
          .filter((x) => x.activities.some((a) => a.target?.kind === "product" && a.target.id === p.id && a.detail?.kind === "sec"))
          .map((x) => x.name.split(" ")[0]),
      ),
    ];
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Security")}</h3>
      <div className="row" style={{ gap: 6, alignItems: "center" }}>
        <span className="small" style={{ minWidth: 150 }}>
          {tr("Security maturity {{v0}}%", { v0: Math.round(m * 100) })}
        </span>
        <Bar v={m * 100} c="var(--good)" />
      </div>
      <p className="small">
        {tr(
          "A breach now would cost {{v0}}% less than average and take about {{v1}} days to find and contain (IBM 2023: 277 days on average, 108 fewer with mature security).",
          { v0: Math.round(privacy(s).saves * m * 100), v1: contain },
        )}
      </p>
      <p className="small mute">
        {tr(
          "Doing security work: {{v0}}. Security engineers do it on their products; a team with the Security duty does it on every product it covers. Others work at the pace of their security skill until they learn.",
          { v0: who.length ? who.join(", ") : tr("nobody") },
        )}
      </p>
    </div>
  );
}
