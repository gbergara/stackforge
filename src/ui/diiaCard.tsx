// [#80] Company → Employment: Diia City (Ukraine) or IT accreditation (Russia), and who is serving.
import { tr } from "../i18n";
import { fmt$, type GameState } from "../engine";
import { dateOf, dateStr } from "../engine/core";
import { employment } from "../engine/employment";
import { dispatch } from "./store";

/** 24 February 2022 */
const WAR = 20220224;

export function DiiaCard({ s }: { s: GameState }) {
  const d = dateOf(s),
    k = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const has = (cc: string) => s.company?.cc === cc || (s.entities ?? []).some((e) => e.cc === cc);
  const away = s.people.filter((p) => p.service != null);
  if (has("RU") && k >= WAR) return <RuCard s={s} away={away} />;
  if (!has("UA") || k < 20220208) return null;
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Ukraine: Diia City")}</h3>
      <p className="small">
        {tr(
          "A special regime for IT companies: the employer's 22% social contribution is paid on the minimum wage ({{v0}} a month) instead of on each salary.",
          {
            v0: fmt$(employment(s).minimumUA),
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
      {k >= WAR && (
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

function RuCard({ s, away }: { s: GameState; away: GameState["people"] }) {
  return (
    <div className="card stack" style={{ gap: 6 }}>
      <h3>{tr("Russia: IT accreditation")}</h3>
      <p className="small">
        {tr(
          "Accredited IT companies pay 0% profit tax in 2022–2024 and 5% after, 7.6% employer contributions, and their staff are deferred from mobilisation.",
        )}
      </p>
      {s.itAcc != null ? (
        <p className="small good">{tr("Accredited since {{v0}}.", { v0: dateStr(s, s.itAcc) })}</p>
      ) : (
        <button type="button" className="btn sm" style={{ justifySelf: "start" }} onClick={() => dispatch({ t: "accreditIT" })}>
          {tr("Apply for IT accreditation")}
        </button>
      )}
      {away.map((p) => (
        <p key={p.id} className="small">
          {tr("{{name}}: serving in the armed forces since {{v0}}, job kept, unpaid.", { name: p.name, v0: dateStr(s, p.service!) })}
        </p>
      ))}
    </div>
  );
}
