// [#80] Company → Employment: Diia City for a company with an entity in Ukraine, and who is serving.
import { tr } from "../i18n";
import { fmt$, type GameState } from "../engine";
import { dateOf, dateStr } from "../engine/core";
import { atWar, DIIA_FROM, minWageEur } from "../engine/war";
import { dispatch } from "./store";

export function DiiaCard({ s }: { s: GameState }) {
  const d = dateOf(s),
    k = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const inUA = s.company?.cc === "UA" || (s.entities ?? []).some((e) => e.cc === "UA");
  if (!inUA || k < DIIA_FROM) return null;
  const away = s.people.filter((p) => p.service != null);
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Ukraine: Diia City")}</h3>
      <p className="small">
        {tr(
          "A special regime for IT companies: the employer's 22% social contribution is paid on the minimum wage ({{v0}} a month) instead of on each salary.",
          {
            v0: fmt$(minWageEur(s)),
          },
        )}
      </p>
      {s.diia != null ? (
        <p className="small good">{tr("Resident since {{v0}}.", { v0: dateStr(s, s.diia) })}</p>
      ) : (
        <button type="button" className="btn sm" style={{ justifySelf: "start" }} onClick={() => dispatch({ t: "joinDiia" })}>
          {tr("Join Diia City")}
        </button>
      )}
      {atWar(s) && (
        <p className="small mute">
          {tr(
            "Martial law: men aged 18–60 can't leave Ukraine, and staff may be called up. Residents may reserve up to half of their liable staff.",
          )}
        </p>
      )}
      {away.map((p) => (
        <p key={p.id} className="small">
          {tr("{{name}}: serving in the armed forces since {{v0}}, job kept, unpaid.", { name: p.name, v0: dateStr(s, p.service!) })}
        </p>
      ))}
    </div>
  );
}
