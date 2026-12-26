import { useId, useRef, useState } from "react";
import { locale, perLang, tr, tx } from "../i18n";
import { CITIES } from "../engine/data/offices";
import { CNAME } from "../engine/data/people";

const regions = perLang(() => {
  const names = new Intl.DisplayNames([locale()], { type: "region" });
  return Object.fromEntries(Object.keys(CNAME).map((cc) => [cc, /^[A-Z]{2}$/.test(cc) ? (names.of(cc) ?? CNAME[cc]) : CNAME[cc]]));
});
export const countryLabel = (cc: string) => regions[cc] ?? CNAME[cc] ?? cc;
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replaceAll("ł", "l").replaceAll("ø", "o");
const cities = perLang(() =>
  CITIES.map((c) => {
    const name = tr(c.l);
    return { ...c, name, aliases: [fold(name), fold(c.l), ...(c.region ? [fold(c.region)] : [])] };
  }),
);
const countries = [...new Set(CITIES.map((c) => c.cc))];
type Match = { cc: string; city?: string; label: string };
export function searchPlaces(query: string, allowed: readonly string[] = countries): Match[] {
  const q = fold(query.trim());
  if (!q) return [];
  const matches: Match[] = [];
  const codes = new Set(allowed);
  for (const cc of codes) {
    const label = countryLabel(cc);
    if ([label, CNAME[cc] ?? cc].some((name) => fold(name).includes(q))) matches.push({ cc, label });
  }
  for (const c of cities) {
    if (!codes.has(c.cc)) continue;
    if (c.aliases.some((alias) => alias.includes(q))) {
      matches.push({ cc: c.cc, city: c.id, label: tr("{{city}}, {{country}}", { city: c.name, country: countryLabel(c.cc) }) });
    }
  }
  return matches
    .sort((a, b) => Number(fold(b.label).startsWith(q)) - Number(fold(a.label).startsWith(q)) || a.label.localeCompare(b.label, locale()))
    .slice(0, 80);
}

export function PlaceSearch({ allowed, pick }: { allowed?: readonly string[]; pick: (cc: string, city?: string) => void }) {
  const id = useId(),
    list = useRef<HTMLSpanElement>(null);
  const [query, setQuery] = useState(""),
    [index, setIndex] = useState(0);
  const results = searchPlaces(query, allowed),
    active = Math.min(index, results.length - 1);
  const clear = () => {
    setQuery("");
    setIndex(0);
  };
  const choose = (m: Match) => {
    clear();
    pick(m.cc, m.city);
  };
  const label = tr("Search countries and cities");
  return (
    <span className="place-search">
      <input
        type="text"
        role="combobox"
        autoComplete="off"
        aria-autocomplete="list"
        aria-label={label}
        placeholder={label}
        aria-expanded={!!results.length}
        aria-controls={results.length ? id : undefined}
        aria-activedescendant={active >= 0 ? id + active : undefined}
        value={query}
        onBlur={clear}
        onChange={(e) => {
          setQuery(e.target.value);
          setIndex(0);
        }}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (!query) {
            if (e.key === "Enter") e.preventDefault();
            return;
          }
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            clear();
          }
          if (e.key === "Enter") {
            e.preventDefault();
            if (results[active]) choose(results[active]);
          }
          if (results.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            const next = (active + (e.key === "ArrowDown" ? 1 : -1) + results.length) % results.length;
            setIndex(next);
            list.current?.children[next]?.scrollIntoView({ block: "nearest" });
          }
        }}
      />
      {results.length > 0 ? (
        <span className="place-results" role="listbox" id={id} ref={list} aria-label={label}>
          {results.map((m, i) => (
            // biome-ignore lint/a11y/useKeyWithClickEvents: an ARIA combobox: focus stays in the input (aria-activedescendant); arrows and Enter pick
            // biome-ignore lint/a11y/useFocusableInteractive: as above, the option isn't focused itself
            <span
              key={m.cc + (m.city ?? "")}
              role="option"
              id={id + i}
              aria-selected={active === i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(m)}
            >
              {tx(m.label)}
            </span>
          ))}
        </span>
      ) : (
        query.trim() && (
          <span role="status" className="place-results">
            {tr("No matching places")}
          </span>
        )
      )}
    </span>
  );
}
