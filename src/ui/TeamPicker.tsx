// [#273] Shared team combobox: groups Current team / Other teams / No team, shows member count and colour.
import type { CSSProperties } from "react";
import type { GameState, Team } from "../engine";
import { teamLabel } from "../engine/teamNames";
import { tr } from "../i18n";
import { Combobox, type ComboOption } from "./Combobox";

export function TeamPicker({
  s,
  value,
  onChange,
  label,
  id,
  teams,
  allowNone = true,
  noneLabel,
  style,
  disabled,
}: {
  s: GameState;
  value: string;
  onChange: (v: string) => void;
  label: string;
  id?: string;
  teams?: Team[];
  allowNone?: boolean;
  noneLabel?: string;
  style?: CSSProperties;
  disabled?: boolean;
}) {
  const list = teams ?? s.teams,
    opts: ComboOption[] = [];
  if (allowNone) opts.push({ value: "", label: noneLabel ?? tr("No team"), group: tr("No team") });
  for (const t of list) {
    const cur = t.id === value;
    opts.push({
      value: t.id,
      label: teamLabel(t),
      hint: t.sub
        ? tr("{{n}} people · {{sub}} subsidiary", { n: t.members.length, sub: s.subs?.find((x) => x.id === t.sub)?.name ?? "?" })
        : tr("{{n}} people", { n: t.members.length }),
      group: cur ? tr("Current team") : tr("Other teams"),
      color: t.color,
    });
  }
  return <Combobox value={value} options={opts} onChange={onChange} label={label} id={id} style={style} disabled={disabled} />;
}
