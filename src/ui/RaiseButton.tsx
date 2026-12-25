// [#240] Salary raises ask for a confirmation click first, then show the new salary in a toast.
import { useRef, useState } from "react";
import { fmt$ } from "../engine";
import { raiseTarget } from "../engine/payreview";
import { tr } from "../i18n";
import { dispatch } from "./store";

export function RaiseButton({ id, pct, salary, label, title }: { id: string; pct: number; salary: number; label: string; title?: string }) {
  const [request, setRequest] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const target = raiseTarget(salary, pct);
  const offer = JSON.stringify([id, pct, salary]);
  const armed = request === offer;
  return (
    <span className="row" style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }}>
      <button
        ref={trigger}
        className="btn sm"
        title={armed ? undefined : (title ?? tr("New salary {{v0}}/mo · morale up", { v0: fmt$(target) }))}
        onClick={() => setRequest(armed ? "" : offer)}
      >
        {armed ? tr("Cancel") : label}
      </button>
      {armed && (
        <button
          className="btn sm primary"
          onClick={() => {
            setRequest("");
            trigger.current?.focus();
            dispatch({ t: "raise", id, pct });
          }}
        >
          {tr("Confirm +{{v}}% · {{salary}}/mo", { v: pct, salary: fmt$(target) })}
        </button>
      )}
    </span>
  );
}
