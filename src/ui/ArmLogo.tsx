// [#350] The sign of an outsourcing company: its initials on its own colour.
import type { Sub } from "../engine/acquisitions";
import { inkOn } from "./kit";

export const ARM_COLORS = ["#2563eb", "#0f766e", "#7c3aed", "#b91c1c", "#c2410c", "#4d7c0f", "#be185d", "#334155"];
export const armColor = (x: Pick<Sub, "color">) => (x.color && /^#[0-9a-f]{6}$/i.test(x.color) ? x.color : ARM_COLORS[0]);
export const initials = (name: string) => {
  const w = name.split(/\s+/).filter(Boolean);
  return ((w[0]?.[0] ?? "?") + (w.length > 1 ? w[w.length - 1][0] : (w[0]?.[1] ?? ""))).toUpperCase();
};
export function ArmLogo({ x, size = 44 }: { x: Pick<Sub, "name" | "color">; size?: number }) {
  const c = armColor(x);
  return (
    <span
      className="armlogo"
      aria-hidden="true"
      style={{ background: c, color: inkOn(c), width: size, height: size, fontSize: Math.round(size * 0.4) }}
    >
      {initials(x.name)}
    </span>
  );
}
