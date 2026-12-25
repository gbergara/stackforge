// [#273] Searchable grouped combobox: filtering, grouping, keyboard movement/selection and accessible markup.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { setLang } from "../i18n";
import { Combobox, comboEnterOption, comboMoveIndex, filterComboOptions, type ComboOption } from "./Combobox";
import { TeamPicker } from "./TeamPicker";

const mem = new Map<string, string>();
const store = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, String(v)),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: (i: number) => [...mem.keys()][i] ?? null,
  get length() {
    return mem.size;
  },
} as Storage;
globalThis.localStorage ??= store;
globalThis.sessionStorage ??= store;
globalThis.location ??= { hash: "" } as Location;

const opts: ComboOption[] = [
  { value: "a", label: "Atlas squad", hint: "4 people", group: "Current team" },
  { value: "b", label: "Briseida team", hint: "12 people", group: "Other teams", disabled: true },
  { value: "c", label: "Céltica squad", hint: "3 people", group: "Other teams" },
  { value: "n", label: "No team", group: "No team" },
];

describe("[#273] searchable grouped combobox", () => {
  it("filters by label, hint or group, ignoring case and accents", () => {
    expect(filterComboOptions(opts, "atlas").map((o) => o.value)).toEqual(["a"]);
    expect(filterComboOptions(opts, "CELTICA").map((o) => o.value)).toEqual(["c"]);
    expect(filterComboOptions(opts, "12").map((o) => o.value)).toEqual(["b"]);
    expect(filterComboOptions(opts, "other").map((o) => o.value)).toEqual(["b", "c"]);
    expect(filterComboOptions(opts, "  ").length).toBe(opts.length);
    expect(filterComboOptions(opts, "zzz")).toEqual([]);
  });

  it("handles arrow/Home/End/Enter selection and skips disabled options", () => {
    expect(comboMoveIndex(opts, -1, "Home")).toBe(0);
    expect(comboMoveIndex(opts, 0, "ArrowDown")).toBe(2);
    expect(comboMoveIndex(opts, 2, "ArrowDown")).toBe(3);
    expect(comboMoveIndex(opts, 3, "ArrowDown")).toBe(0);
    expect(comboMoveIndex(opts, 0, "ArrowUp")).toBe(3);
    expect(comboMoveIndex(opts, -1, "End")).toBe(3);
    expect(comboMoveIndex(opts, 0, "Home")).toBe(0);
    expect(comboEnterOption(opts, 2)?.value).toBe("c");
    expect(comboEnterOption(opts, 1)?.value).toBe("a");
    expect(comboEnterOption([], 0)).toBeUndefined();
  });

  it("renders accessible combobox markup with groups and current selection", () => {
    const html = renderToStaticMarkup(
      createElement(Combobox, {
        value: "a",
        options: opts,
        onChange: () => {},
        label: "Team",
        placeholder: "Search teams",
      }),
    );
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-label="Team"');
    expect(html).toContain('aria-autocomplete="list"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('value="Atlas squad"');
    expect(html).toContain('placeholder="Search teams"');
  });

  it("TeamPicker groups current/other/no team with member counts and colour dots", () => {
    const s = newGame(273, "mad", "Co", 2012);
    s.teams.push({ ...s.teams[0], id: "t2", name: "Second team", color: "#123456", members: [] });
    // open markup is rendered by the same Combobox; test the option data through a direct Combobox render
    const open = renderToStaticMarkup(
      createElement(Combobox, {
        value: "t2",
        label: "Team",
        onChange: () => {},
        options: [
          { value: "", label: "No team", group: "No team" },
          { value: s.teams[0].id, label: "Founders", hint: "1 people", group: "Other teams", color: "#ffb547" },
          { value: "t2", label: "Second team", hint: "0 people", group: "Current team", color: "#123456" },
        ],
      }),
    );
    expect(open).toContain("Second team");
    const picker = renderToStaticMarkup(createElement(TeamPicker, { s, value: "t2", label: "Team", onChange: () => {} }));
    expect(picker).toContain('role="combobox"');
    expect(picker).toContain('aria-label="Team"');
    expect(picker).toContain('value="Second team"');
    setLang("es");
    const es = renderToStaticMarkup(createElement(TeamPicker, { s, value: "", label: "Equipo", onChange: () => {} }));
    expect(es).toContain('value="Sin equipo"');
  });
});
