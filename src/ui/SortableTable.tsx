import { Children, cloneElement, Fragment, isValidElement, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { locale } from "../i18n";

type Part = ReactElement<
  ComponentProps<"th"> & {
    "data-sort"?: string | number;
    "data-fixed"?: boolean;
    value?: string | number;
    v?: number;
  }
>;
type Direction = "ascending" | "descending";
export type TableSort = { column: number; direction: Direction };

// Flatten conditional columns and fragments without rendering components or
// touching the DOM. Keep React's scoped keys with each row and its controls.
function parts(children: ReactNode): Part[] {
  return Children.toArray(children).flatMap((child) => {
    if (!isValidElement<Part["props"]>(child)) return [];
    return child.type === Fragment ? parts(child.props.children) : [child];
  });
}

function content(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(content).join(" ");
  if (!isValidElement<Part["props"]>(node)) return "";
  return String(node.props["data-sort"] ?? node.props.value ?? node.props.v ?? content(node.props.children));
}

// Prefer source values for rounded currency, dates, bars and composite cells.
function value(cell?: Part) {
  if (!cell) return null;
  const raw = cell.props["data-sort"] ?? content(cell).trim();
  if (typeof raw === "number") return raw;
  if (!raw || raw === "—") return null;
  const match = raw
    .replace(/^×/, "")
    .replace(/[€$\s]/g, "")
    .replace("−", "-")
    .match(/^([+-]?[\d.,]+)([kMB]?)(?:%|×|x|d|h|min|\/mo)?$/);
  if (!match) return raw;
  // Currency uses the game locale. Plain decimals from toFixed use a dot.
  const spanish = locale().startsWith("es") && (raw.includes("€") || match[1].includes(",") || /^[-+]?\d{1,3}(\.\d{3})+$/.test(match[1]));
  const number = Number(spanish ? match[1].replace(/\./g, "").replace(",", ".") : match[1].replace(/,/g, ""));
  return Number.isFinite(number) ? number * ({ k: 1e3, M: 1e6, B: 1e9 }[match[2]] ?? 1) : raw;
}

export function sortedRows(children: ReactNode, { column, direction }: TableSort) {
  const rows = parts(children);
  const collator = new Intl.Collator(locale(), { numeric: true, sensitivity: "base" });
  const entries = rows.flatMap((row) => {
    const cells = parts(row.props.children);
    if (row.props["data-fixed"] || cells[0]?.props.colSpan) return [];
    return [{ row, key: value(cells[column]) }];
  });
  const sortable = new Set(entries.map((e) => e.row));
  entries.sort(({ key: a }, { key: b }) => {
    if (a == null || b == null) return Number(a == null) - Number(b == null);
    const order = typeof a === "number" && typeof b === "number" ? a - b : collator.compare(String(a), String(b));
    return direction === "ascending" ? order : -order;
  });
  let i = 0;
  return rows.map((row) => (sortable.has(row) ? entries[i++].row : row));
}

type Props = ComponentProps<"table"> & { order?: TableSort; onOrder?: (sort: TableSort) => void };

export function SortableTable({ children, order, onOrder, ...props }: Props) {
  const [local, setLocal] = useState<TableSort>();
  const sort = onOrder ? order : local;
  const setSort = onOrder ?? setLocal;
  function header(th: Part, column: number) {
    const { children: label, onClick, "aria-sort": controlled } = th.props;
    if (!content(label).trim() || (onClick && !controlled)) return th;
    const direction = controlled ?? (sort?.column === column ? sort.direction : undefined);
    const arrow = direction === "ascending" ? " ↑" : direction === "descending" ? " ↓" : "";
    return cloneElement(
      th,
      { scope: "col", "aria-sort": direction === "none" ? undefined : direction },
      <button
        type="button"
        className="sort-heading"
        onClick={controlled ? undefined : () => setSort({ column, direction: direction === "ascending" ? "descending" : "ascending" })}
      >
        {label}
        <span aria-hidden="true">{arrow}</span>
      </button>,
    );
  }
  return (
    <table {...props}>
      {parts(children).map((section) => {
        if (section.type === "thead")
          return cloneElement(
            section,
            {},
            parts(section.props.children).map((row) => cloneElement(row, {}, parts(row.props.children).map(header))),
          );
        if (section.type === "tbody")
          return cloneElement(section, {}, sort ? sortedRows(section.props.children, sort) : parts(section.props.children));
        return section;
      })}
    </table>
  );
}
