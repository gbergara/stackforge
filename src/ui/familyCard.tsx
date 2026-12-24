// [#30] Life → overview: partner and children, as your choices.
import { tr } from "../i18n";
import { fmt$, type GameState } from "../engine";
import { dateStr, year } from "../engine/core";
import { childCost, fecundity, kidsCost, LOOK_P, onLeave } from "../engine/family";
import { ageOf, isMinor } from "../engine/age";
import { dispatch } from "./store";

const act = (a: import("../engine/family").FamilyAct) => () => dispatch({ t: "family", a });

export function FamilyCard({ s }: { s: GameState }) {
  const f = s.family ?? { kids: [] },
    p = f.partner;
  return (
    <section className="card stack" style={{ gap: 8 }} aria-label={tr("Family")}>
      <h3>{tr("Family")}</h3>
      {!p ? (
        f.looking != null ? (
          <div className="row between small" style={{ gap: 8 }}>
            <span>{tr("You're open to meeting someone: about a {{v0}}% chance each month.", { v0: (LOOK_P * 100).toFixed(1) })}</span>
            <button type="button" className="btn sm ghost" onClick={act("stopLook")}>
              {tr("Stop looking")}
            </button>
          </div>
        ) : (
          <div className="row between small" style={{ gap: 8 }}>
            <span className="mute">{tr("Single.")}</span>
            <button type="button" className="btn sm" onClick={act("look")}>
              {tr("Look for a partner")}
            </button>
          </div>
        )
      ) : (
        <div className="row between small" style={{ gap: 8 }}>
          <span>
            {p.home != null
              ? tr("Living with {{name}} since {{v0}}: you split the home's costs.", { name: p.name, v0: dateStr(s, p.home) })
              : tr("Together with {{name}} since {{v0}}.", { name: p.name, v0: dateStr(s, p.since) })}
          </span>
          {p.home == null && (
            <button type="button" className="btn sm" onClick={act("moveIn")}>
              {tr("Move in together")}
            </button>
          )}
        </div>
      )}
      {p && !isMinor(s) && !f.due && (
        <div className="row between small" style={{ gap: 8, flexWrap: "wrap" }}>
          {f.trying ? (
            <>
              <span>
                {tr("Trying for a child: about a {{v0}}% chance each month at your age.", { v0: Math.round(fecundity(ageOf(s)) * 100) })}
              </span>
              <button type="button" className="btn sm ghost" onClick={act("stopTry")}>
                {tr("Stop trying")}
              </button>
            </>
          ) : (
            <>
              <span className="mute">{tr("A child costs about {{v0}} a month.", { v0: fmt$(childCost(year(s))) })}</span>
              <span className="row" style={{ gap: 6 }}>
                <button type="button" className="btn sm" onClick={act("tryMe")}>
                  {tr("Try for a child (you carry)")}
                </button>
                <button type="button" className="btn sm" onClick={act("tryPartner")}>
                  {tr("Try for a child ({{name}} carries)", { name: p.name })}
                </button>
              </span>
            </>
          )}
        </div>
      )}
      {f.due && <p className="small">{tr("A baby is due on {{v0}}.", { v0: dateStr(s, f.due.day) })}</p>}
      {f.kids.map((k) => (
        <p key={k.born} className="small">
          {tr("{{name}}, born {{v0}}", { name: k.name, v0: dateStr(s, k.born) })}
        </p>
      ))}
      {f.kids.length > 0 && (
        <p className="small mute">{tr("Your share of the children's costs: {{v0}} a month.", { v0: fmt$(kidsCost(s)) })}</p>
      )}
      {onLeave(s) && f.leave && <p className="small">{tr("On leave until {{v0}}: you don't work.", { v0: dateStr(s, f.leave.to) })}</p>}
    </section>
  );
}
