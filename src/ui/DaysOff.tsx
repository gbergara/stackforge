// [#407] Your own days off: choose how many working days (1 to min(10, days left)) and book them all at once.
import { useEffect, useId, useState } from "react";
import { shortDate, type GameState } from "../engine";
import { daysOffMax } from "../engine/vacation";
import { tr } from "../i18n";
import { Pill } from "./kit";
import { dispatch } from "./store";

export function DaysOff({ s }: { s: GameState }) {
  const me = s.people.find((p) => p.founder),
    max = daysOffMax(s),
    [draft, setDraft] = useState(() => String(Math.min(5, Math.max(1, max))));
  const id = useId(),
    hintId = `${id}-hint`,
    errId = `${id}-err`;
  useEffect(() => {
    setDraft((v) => {
      const n = Number(v);
      return v.trim() !== "" && Number.isFinite(n) && n > max && max >= 1 ? String(max) : v;
    });
  }, [max]);
  if (!me) return null;
  if (me.vac)
    return (
      <Pill k="info">
        {tr("{{v0}}: {{days}} day{{v2}}, back {{v3}}", {
          v0: s.day >= me.vac.from ? tr("On holiday") : tr("Booked"),
          days: me.vac.days,
          v2: me.vac.days === 1 ? "" : "s",
          v3: shortDate(s, me.vac.to + 1),
        })}
      </Pill>
    );
  if (max <= 0) return <span className="small mute">{tr("No holidays left this year.")}</span>;
  const n = Number(draft),
    valid = draft.trim() !== "" && Number.isInteger(n) && n >= 1 && n <= max;
  return (
    <span className="row small" style={{ gap: 6, flexWrap: "wrap" }}>
      <label htmlFor={id} className="row" style={{ gap: 4 }}>
        <span className="mute">{tr("Days off")}</span>
        <input
          id={id}
          type="number"
          className="num"
          style={{ width: 64 }}
          min={1}
          max={max}
          step={1}
          value={draft}
          aria-invalid={!valid}
          aria-describedby={valid ? hintId : `${hintId} ${errId}`}
          onChange={(e) => setDraft(e.target.value)}
        />
      </label>
      <button
        className="btn sm"
        disabled={!valid}
        onClick={() => {
          if (valid) dispatch({ t: "myVacation", days: n });
        }}
      >
        {tr("Book days off")}
      </button>
      <span id={hintId} className="dim">
        {tr("Up to {{max}} working days", { max })}
      </span>
      {!valid && (
        <span id={errId} role="alert" className="small bad">
          {tr("Between 1 and {{max}} working days.", { max })}
        </span>
      )}
    </span>
  );
}
