// [#33] Choosing the industry a business product is built for, and what that means for it.
import type { GameState, Product } from "../engine";
import { INDUSTRIES, INDUSTRY, type IndustryId } from "../engine/data/industries";
import { missingRules } from "../engine/industry";
import { tr } from "../i18n/core";
import { dispatch } from "./store";

const optLabel = (id: IndustryId) =>
  tr("{{ind}} ({{v0}}% of companies, {{v1}}× spending)", {
    ind: tr(INDUSTRY[id].l),
    v0: (INDUSTRY[id].share * 100).toFixed(1),
    v1: INDUSTRY[id].value.toFixed(2),
  });

export function IndustryPick({ id, value, onChange }: { id: string; value: IndustryId | ""; onChange: (v: IndustryId | "") => void }) {
  return (
    <div className="field">
      <label htmlFor={id}>{tr("Built for")}</label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value as IndustryId | "")}>
        <option value="">{tr("Every industry")}</option>
        {INDUSTRIES.map((i) => (
          <option key={i.id} value={i.id}>
            {optLabel(i.id)}
          </option>
        ))}
      </select>
      <span className="mute small">
        {value
          ? tr("Sells to that share of companies, at prices scaled by what they spend. Compare them on the Industries screen.")
          : tr("Sells to every company at the average price. Compare industries on the Industries screen.")}
      </span>
    </div>
  );
}

export function IndustryLine({ s, p }: { s: GameState; p: Product }) {
  const miss = missingRules(s, p);
  return (
    <div className="stack small" style={{ gap: 4, marginTop: 4 }}>
      <IndustryPick id={`ind-${p.id}`} value={p.industry ?? ""} onChange={(v) => dispatch({ t: "industry", id: p.id, industry: v })} />
      {miss.length > 0 && (
        <span className="bad">
          {tr("It can't win customers there until it ships: {{list}} (Backlog).", { list: miss.map((r) => tr(r.f!)).join(", ") })}
        </span>
      )}
    </div>
  );
}
