// Warns that a team already has a manager: another manager is allowed (for overlap during a handover), but only one
// leads. Shared by the job form, moves and promotions so every warning reads the same and agrees with Dzygar.
import type { GameState } from "../engine";
import { teamState } from "../engine/teamPage";
import { teamLabel } from "../engine/teamNames";
import { tr } from "../i18n";

export function ManagerWarning({
  s,
  team,
  person,
  exclude,
  onConfirm,
  onCancel,
}: {
  s: GameState;
  team: string;
  /** the person being added; when they are already in the team they don't count as a clash */
  person?: string;
  /** people being moved together, left out of the team's existing managers */
  exclude?: string[];
  onConfirm?: () => void;
  onCancel?: () => void;
}) {
  const others = teamState(s, team).managers.filter((m) => m.id !== person && !exclude?.includes(m.id));
  if (!others.length) return null;
  const t = s.teams.find((x) => x.id === team);
  const lead = s.people.find((p) => p.id === others[0].id);
  return (
    <div className="alert warn small manager-warning" data-manager-warning="">
      <div className="stack" style={{ gap: 6 }}>
        <span>
          {tr(
            "{{team}} already has a manager: {{name}}. A second manager is allowed, but only one leads the team; the others still spend their share of the day leading.",
            { team: t ? teamLabel(t) : "", name: lead?.name ?? tr("someone") },
          )}
        </span>
        {onConfirm && (
          <div className="row" style={{ gap: 6 }}>
            <button type="button" className="btn sm primary" onClick={onConfirm}>
              {tr("Confirm anyway")}
            </button>
            <button type="button" className="btn sm ghost" onClick={onCancel}>
              {tr("Cancel")}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
