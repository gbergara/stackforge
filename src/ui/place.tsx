import { tr } from "../i18n";
// [M122] Pick a place: continent → country → city. Used wherever you choose where to live, open an office or look at listings.
import { CITIES, cityById } from "../engine/data/offices";
import { PlaceSearch, countryLabel as nm } from "./PlaceSearch";
import { flag } from "../engine/data/people";
import { CONTINENT_OF, type Continent } from "../engine/data/atlas/parse";

export interface Place {
  cont?: Continent;
  cc?: string;
  city?: string;
}
const CONTS: Continent[] = [
  "Europe",
  "Middle East",
  "Asia",
  "Africa",
  "North America",
  "Central America & Caribbean",
  "South America",
  "Oceania",
];
/** continent names, for the language files */
export const contLabels = () => [
  tr("Europe"),
  tr("Middle East"),
  tr("Asia"),
  tr("Africa"),
  tr("North America"),
  tr("Central America & Caribbean"),
  tr("South America"),
  tr("Oceania"),
];
export const contOf = (cc: string): Continent => CONTINENT_OF[cc] ?? "Europe";
/** does a city fall within a place */
export const inPlace = (p: Place, city: string) => {
  const c = cityById(city);
  return !!c && (!p.city || p.city === city) && (!p.cc || p.cc === c.cc) && (!p.cont || contOf(c.cc) === p.cont);
};
export const placeLabel = (p: Place) => (p.city ? tr(cityById(p.city).l) : p.cc ? nm(p.cc) : (p.cont ?? tr("the whole world")));
/** A place from a city id (all three levels set). */
export const placeOfCity = (city: string): Place => {
  const c = cityById(city);
  return { cont: contOf(c.cc), cc: c.cc, city };
};

/** Three selects. `all` lets each level be left open ("All countries"); `count` shows how many listings each option has. */
export function PlacePicker({
  value,
  onChange,
  all = true,
  count,
}: {
  value: Place;
  onChange: (p: Place) => void;
  all?: boolean;
  count?: (p: Place) => number;
}) {
  const ccs = [...new Set(CITIES.map((c) => c.cc))]
    .filter((cc) => !value.cont || contOf(cc) === value.cont)
    .sort((a, b) => nm(a).localeCompare(nm(b)));
  const cities = value.cc ? CITIES.filter((c) => c.cc === value.cc).sort((a, b) => tr(a.l).localeCompare(tr(b.l))) : [];
  const n = (p: Place) => {
    const k = count?.(p);
    return k ? ` (${k})` : "";
  };
  const pickCc = (cc: string) => {
    if (!cc) return onChange({ cont: value.cont });
    const cs = CITIES.filter((c) => c.cc === cc);
    onChange({ cont: contOf(cc), cc, city: all ? undefined : cs[0].id });
  };
  return (
    <span className="row" style={{ gap: 6, flexWrap: "wrap" }}>
      <PlaceSearch pick={(cc, city) => (city ? onChange(placeOfCity(city)) : pickCc(cc))} />
      <select
        aria-label={tr("Continent")}
        value={value.cont ?? ""}
        onChange={(e) => {
          const c = (e.target.value || undefined) as Continent | undefined;
          if (all || !c) onChange({ cont: c });
          else {
            const cc = [...new Set(CITIES.map((x) => x.cc))].filter((x) => contOf(x) === c).sort((a, b) => nm(a).localeCompare(nm(b)))[0];
            onChange({ cont: c, cc, city: CITIES.find((x) => x.cc === cc)!.id });
          }
        }}
        style={{ width: "auto" }}
      >
        {all && <option value="">{tr("🌍 All continents{{v0}}", { v0: n({}) })}</option>}
        {CONTS.map((c) => (
          <option key={c} value={c}>
            {tr(c)}
            {n({ cont: c })}
          </option>
        ))}
      </select>
      <select
        aria-label={tr("Country")}
        value={value.cc ?? ""}
        onChange={(e) => pickCc(e.target.value)}
        style={{ width: "auto", maxWidth: 220 }}
      >
        {all && (
          <option value="">{tr("All countries{{v0}}", { v0: value.cont ? tr(" in {{cont}}", { cont: tr(value.cont) }) : "" })}</option>
        )}
        {ccs.map((cc) => (
          <option key={cc} value={cc}>
            {flag(cc)} {nm(cc)}
            {n({ cc })}
          </option>
        ))}
      </select>
      {value.cc && (cities.length > 1 || !all) && (
        <select
          aria-label={tr("City")}
          value={value.city ?? ""}
          onChange={(e) => onChange({ ...value, city: e.target.value || undefined })}
          style={{ width: "auto" }}
        >
          {all && <option value="">{tr("All cities")}</option>}
          {cities.map((c) => (
            <option key={c.id} value={c.id}>
              {tr(c.l)}
              {n({ city: c.id })}
            </option>
          ))}
        </select>
      )}
    </span>
  );
}
