// [#273] Accessible searchable, grouped combobox for long lists (teams, roles, countries, people, products).
import { useEffect, useId, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { tr } from "../i18n";

export interface ComboOption {
  value: string;
  label: string;
  hint?: string;
  group?: string;
  color?: string;
  disabled?: boolean;
}
export interface ComboboxProps {
  value: string;
  options: ComboOption[];
  onChange: (value: string) => void;
  label: string;
  id?: string;
  placeholder?: string;
  style?: CSSProperties;
  disabled?: boolean;
  clearable?: boolean;
  /** Put the hint on its own line under the label (for long labels/hints such as team member pickers). */
  stacked?: boolean;
  className?: string;
}
/** Pure filter used by the combobox: matches label, hint or group, case/accents tolerant. */
export function filterComboOptions(options: ComboOption[], query: string): ComboOption[] {
  const q = query
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
  if (!q) return options;
  const norm = (x: string) =>
    x
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
  return options.filter((o) => norm(o.label).includes(q) || norm(o.hint ?? "").includes(q) || norm(o.group ?? "").includes(q));
}
/** Next enabled option index for ArrowUp/Down/Home/End. Returns -1 when none. */
export function comboMoveIndex(options: ComboOption[], current: number, key: string): number {
  const enabled = options.map((o, i) => (o.disabled ? -1 : i)).filter((i) => i >= 0);
  if (!enabled.length) return -1;
  if (key === "Home") return enabled[0];
  if (key === "End") return enabled[enabled.length - 1];
  const pos = enabled.indexOf(current);
  if (key === "ArrowDown") return pos < 0 ? enabled[0] : enabled[(pos + 1) % enabled.length];
  if (key === "ArrowUp") return pos <= 0 ? enabled[enabled.length - 1] : enabled[pos - 1];
  return current;
}
/** What Enter selects: the active option, else the first enabled one. */
export function comboEnterOption(options: ComboOption[], activeIndex: number): ComboOption | undefined {
  if (activeIndex >= 0 && options[activeIndex] && !options[activeIndex].disabled) return options[activeIndex];
  return options.find((o) => !o.disabled);
}
/** One combobox: type to filter; arrows/Home/End move, Enter selects, Escape closes and restores. */
export function Combobox({
  value,
  options,
  onChange,
  label,
  id,
  placeholder,
  style,
  disabled,
  clearable = false,
  stacked = false,
  className = "",
}: ComboboxProps) {
  const auto = useId(),
    inputId = id ?? `cb-${auto}`,
    listId = `${inputId}-list`,
    root = useRef<HTMLDivElement>(null);
  const selected = options.find((o) => o.value === value);
  const [open, setOpen] = useState(false),
    [query, setQuery] = useState(selected?.label ?? ""),
    [active, setActive] = useState("");
  useEffect(() => {
    if (!open) setQuery(selected?.label ?? "");
  }, [open, selected?.label]);
  const shown = filterComboOptions(options, open ? query : "").filter((o) => !o.disabled || o.value === value);
  const groups: { name: string; options: ComboOption[] }[] = [];
  for (const o of shown) {
    const name = o.group ?? "";
    let g = groups.find((x) => x.name === name);
    if (!g) {
      g = { name, options: [] };
      groups.push(g);
    }
    g.options.push(o);
  }
  const activeIndex = shown.findIndex((o) => o.value === active);
  const close = () => {
    setOpen(false);
    setQuery(selected?.label ?? "");
    setActive("");
  };
  const choose = (o: ComboOption | undefined) => {
    if (!o || o.disabled) return;
    onChange(o.value);
    setQuery(o.label);
    setOpen(false);
    setActive("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
      e.preventDefault();
      if (!open) {
        setOpen(true);
        setQuery("");
        const idx = comboMoveIndex(options, -1, "Home");
        setActive(idx >= 0 ? options[idx].value : "");
        return;
      }
      const next = comboMoveIndex(shown, activeIndex, e.key);
      if (next >= 0) setActive(shown[next].value);
    } else if (e.key === "Enter") {
      if (open) {
        e.preventDefault();
        choose(
          shown[
            activeIndex >= 0
              ? activeIndex
              : Math.max(
                  0,
                  shown.findIndex((o) => !o.disabled),
                )
          ],
        );
      }
    } else if (e.key === "Escape") {
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    } else if (e.key === "Tab") {
      if (open) close();
    }
  };
  return (
    <div ref={root} className={"cb " + (stacked ? "stack " : "") + className} style={style}>
      <input
        id={inputId}
        type="text"
        role="combobox"
        aria-label={label}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        aria-activedescendant={open && active ? `${inputId}-opt-${active.replace(/[^a-zA-Z0-9_-]/g, "_")}` : undefined}
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        placeholder={placeholder}
        value={query}
        onBlur={(e) => {
          if (!root.current?.contains(e.relatedTarget as Node | null)) close();
        }}
        onFocus={() => {
          if (!disabled) {
            setOpen(true);
            setQuery("");
            setActive(value);
          }
        }}
        onClick={() => {
          if (!disabled) setOpen(true);
        }}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
          const first = filterComboOptions(options, e.target.value).find((o) => !o.disabled);
          setActive(first?.value ?? "");
        }}
        onKeyDown={onKey}
      />
      {clearable && value && !disabled && (
        <button
          type="button"
          className="cb-clear"
          aria-label={tr("Clear")}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => {
            const empty = options.find((o) => o.value === "");
            if (empty) choose(empty);
            else {
              onChange("");
              setQuery("");
              setOpen(false);
            }
          }}
        >
          ×
        </button>
      )}
      {open && (
        <div id={listId} role="listbox" aria-label={label} className="cb-list" tabIndex={-1}>
          {shown.length ? (
            groups.map((g) => (
              <div key={g.name} role="group" aria-label={g.name || undefined} className="cb-group">
                {g.name && <div className="cb-group-label">{g.name}</div>}
                {g.options.map((o) => (
                  <button
                    key={o.value}
                    type="button"
                    tabIndex={-1}
                    id={`${inputId}-opt-${o.value.replace(/[^a-zA-Z0-9_-]/g, "_")}`}
                    role="option"
                    aria-selected={o.value === value}
                    aria-disabled={o.disabled || undefined}
                    className={
                      "cb-opt" + (o.value === value ? " sel" : "") + (o.value === active ? " active" : "") + (o.disabled ? " dis" : "")
                    }
                    onMouseEnter={() => !o.disabled && setActive(o.value)}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      choose(o);
                    }}
                    onClick={() => choose(o)}
                  >
                    {o.color && <i className="cb-dot" style={{ background: o.color }} aria-hidden="true" />}
                    <span className="cb-label">{o.label}</span>
                    {o.hint && <span className="cb-hint">{o.hint}</span>}
                  </button>
                ))}
              </div>
            ))
          ) : (
            <div className="cb-empty">{tr("No matches")}</div>
          )}
        </div>
      )}
    </div>
  );
}
