// [M122] Every country in the world, in a compact form. Sources, as for data/world.ts: corporate tax (KPMG corporate tax
// rates table 2006–2024, PwC Worldwide Tax Summaries, OECD Tax Database; earlier years from national tax codes),
// employer social security (PwC/KPMG, ISSA country profiles), days to set up a company (World Bank Doing Business
// 2004–2020), developer pay relative to Spain (national statistics, Glassdoor/Stack Overflow surveys, at each year's
// exchange rate), statutory leave, notice and severance (ILO EPLex, national labour codes), fixed-date and Easter public
// holidays (lunar and Islamic holidays are not modelled), common first names and surnames (national statistics and
// civil registries), offices: CBRE / JLL / Cushman & Wakefield / Knight Frank city reports 2019 (smaller cities
// estimated from national price levels, World Bank ICP 2017). Figures for the smallest economies are approximate.
// [#86] The pay path here is a minimum estimate: wages.ts raises it to the pay predicted from the country's GNI per capita
// (World Bank NY.GNP.PCAP.CD, data/gni.ts) by a fit on the surveyed countries; see the "wages" entry in docs.ts.
import type { WorldCountry, WorldCity } from "../world";

/** Continents for grouping places. */
export type Continent =
  "Europe" | "Middle East" | "Asia" | "Africa" | "North America" | "Central America & Caribbean" | "South America" | "Oceania";
const CONT: Record<string, Continent> = {
  EU: "Europe",
  ME: "Middle East",
  AS: "Asia",
  AF: "Africa",
  NA: "North America",
  CA: "Central America & Caribbean",
  SA: "South America",
  OC: "Oceania",
};
export const CONTINENT_OF: Record<string, Continent> = Object.fromEntries(
  (
    [
      ["Europe", "ES PT DE GB FR PL EE UA IT RO NL IE BE CH AT SE DK NO FI CZ HU LT LV BG RS HR GR MD"],
      ["Middle East", "TR IL AE"],
      ["Asia", "IN PH VN SG JP KZ UZ KG"],
      ["Africa", "NG ZA KE EG"],
      ["North America", "US CA MX"],
      ["South America", "BR AR CO CL UY"],
      ["Oceania", "AU"],
    ] as [Continent, string][]
  ).flatMap(([c, l]) => l.split(" ").map((cc) => [cc, c])),
);
const steps = (x: string): [number, number][] =>
  x
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => {
      const [y, v] = p.split(":");
      return [+y, +v];
    });

/** One line per country:
 *  cc|name|continent|cit|ss|setup|pool|vac|pay path|sev|holidays|women|men|surnames|cities|note
 *  cit/ss/setup/path: "year:value …"; sev: "notice months,weeks of pay per year worked[,cap in months]";
 *  cities: "id,name,rent €/m²·mo,price €/m²,desk €/mo,pay index,S|B|E; …" (S steady, B boom, E Spain's cycle)
 *  a line "+cc|cities" adds cities to a country defined elsewhere */
export function parseCountries(raw: string): { countries: WorldCountry[]; cities: WorldCity[] } {
  const countries: WorldCountry[] = [],
    cities: WorldCity[] = [];
  for (const line of raw
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))) {
    const f = line.split("|");
    if (f[0].startsWith("+")) {
      cities.push(...cityList(f[0].slice(1), f[1]));
      continue;
    } // more cities for a country defined elsewhere
    const [cc, l, cont, cit, ss, setup, pool, vac, path, sev, hol, w, m, sur, cs, note] = f;
    CONTINENT_OF[cc] = CONT[cont] ?? "Europe";
    const [nm, wpy, cap] = sev.split(",").map(Number);
    countries.push({
      cc,
      l,
      cit: steps(cit),
      ss: steps(ss),
      setup: steps(setup),
      pool: +pool,
      vac: +vac,
      path: steps(path),
      notes: () => (note ? note.split(";").map((x) => x.trim()) : []),
      names: [w.split(","), m.split(","), sur.split(",")],
      terms: [nm || 0, wpy || 0, cap || 0],
      sev: (yrs, mo, _d, _y, add) => {
        if (nm) add(nm === 1 ? "Notice: one month" : `Notice: ${nm} months`, nm * mo);
        if (wpy) {
          const v = ((mo * 12) / 52) * wpy * Math.max(1, yrs);
          add(
            `Severance: ${wpy === 1 ? "a week" : `${wpy} weeks`} of pay per year worked${cap ? ` (up to ${cap} months)` : ""}`,
            cap ? Math.min(v, cap * mo) : v,
          );
        }
        return `${l}: labour code`;
      },
      hol: hol.trim().split(/\s+/).filter(Boolean),
    });
    cities.push(...cityList(cc, cs));
  }
  return { countries, cities };
}
function cityList(cc: string, cs: string): WorldCity[] {
  return (cs ?? "")
    .split(";")
    .map((x) => x.trim())
    .filter(Boolean)
    .map((c) => {
      const [id, l, rent, price, desk, pay, cy] = c.split(",").map((x) => x.trim());
      return {
        id,
        l,
        cc,
        rent: +rent,
        price: +price,
        desk: +desk,
        pay: +pay,
        cycle: cy === "S" ? "STEADY" : cy === "E" ? "SPAIN" : "BOOM",
      } as WorldCity;
    });
}
