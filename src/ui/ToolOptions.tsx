import { roleTools } from "../engine/data/roleTools";
import { techInYear } from "../engine/data/tech";
import type { RoleId } from "../engine/types";
import { tr } from "../i18n";

// Keep specialist project stacks selectable even when absent from the occupation survey.
export function ToolOptions({ role, yr }: { role: RoleId; yr: number }) {
  const { demand, hot, other } = roleTools(role, yr);
  const matched = new Set([...demand, ...hot, ...other]);
  const group = (label: string, ids: string[]) =>
    ids.length > 0 && (
      <optgroup label={label}>
        {ids.sort().map((id) => (
          <option key={id} value={id}>
            {id}
          </option>
        ))}
      </optgroup>
    );
  return (
    <>
      {group(tr("In demand for this role"), demand)}
      {group(tr("Hot technologies used in this role"), hot)}
      {group(tr("Also used in this role"), other)}
      {group(
        tr("Other tools"),
        techInYear(yr).filter((t) => !matched.has(t)),
      )}
    </>
  );
}
