// [#287] Expanded city/town coverage: search, coordinates, derived prices, maps, old saves and translations.
import { act } from "../testPlay";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { deserialize, newGame, serialize } from "../engine";
import { registerNow } from "../engine/incorporation";
import { CITIES, cityById } from "../engine/data/offices";
import { CITY_COORDS } from "../engine/data/cityCoords";
import { PlacePicker, placeOfCity } from "./place";
import { searchPlaces } from "./PlaceSearch";
import { OsmMap } from "./OsmMap";
import { setLang } from "../i18n";

afterEach(() => setLang("en"));

const ivano = () => CITIES.find((c) => c.l === "Ivano-Frankivsk")!;
const bern = () => CITIES.find((c) => c.l === "Bern" && c.cc === "CH")!;

describe("[#287] expanded real-estate city coverage", () => {
  it("bundles a much wider dataset with unique ids and coordinates for every city", () => {
    expect(CITIES.length).toBeGreaterThanOrEqual(3000);
    expect(CITIES.filter((c) => c.expanded).length).toBeGreaterThanOrEqual(2800);
    expect(new Set(CITIES.map((c) => c.id)).size).toBe(CITIES.length);
    expect(Object.keys(CITY_COORDS).length).toBeGreaterThanOrEqual(CITIES.length);
    for (const c of CITIES) expect(CITY_COORDS[c.id], c.id).toBeTruthy();
    // Corrected curated coords (previously misplaced by name collision)
    expect(CITY_COORDS.nyc[0]).toBeGreaterThan(40);
    expect(CITY_COORDS.bos[1]).toBeLessThan(-70);
    expect(CITY_COORDS.svq[0]).toBeLessThan(38);
  });

  it("finds Ivano-Frankivsk, Bern and regions through search and keeps eligibility filters", () => {
    const ua = searchPlaces("Ivano-Frankivsk")[0];
    expect(ua.cc).toBe("UA");
    expect(ua.city && cityById(ua.city).l).toBe("Ivano-Frankivsk");
    const ch = searchPlaces("Bern")[0];
    expect(ch.cc).toBe("CH");
    expect(ch.city && cityById(ch.city).cc).toBe("CH");
    expect(searchPlaces("Ivano-Frankivsk", ["CH"])).toEqual([]);
    expect(searchPlaces("Ivano-Frankivsk", ["UA"])[0].city).toBe(ua.city);
    // region metadata is searchable too
    expect(searchPlaces("Texas").some((m) => m.cc === "US")).toBe(true);
    expect(searchPlaces("a").length).toBeLessThanOrEqual(80);
  });

  it("derives sane market values from curated anchors and keeps real coordinates/metadata", () => {
    const u = ivano(),
      b = bern();
    expect(u.cc).toBe("UA");
    expect(u.region).toBe("Ivano-Frankivsk");
    expect(u.pop).toBeGreaterThan(200000);
    expect(u.lang).toBe("uk");
    expect(u.expanded).toBe(true);
    expect(Math.abs(CITY_COORDS[u.id][0] - 48.92312)).toBeLessThan(0.1);
    expect(Math.abs(CITY_COORDS[u.id][1] - 24.71248)).toBeLessThan(0.1);
    expect(b.cc).toBe("CH");
    expect(b.lang).toBe("de");
    expect(b.pop).toBeGreaterThan(100000);
    for (const c of [u, b]) {
      const anchors = CITIES.filter((x) => x.cc === c.cc && !x.expanded);
      for (const k of ["rent", "price", "desk", "pay"] as const)
        expect(c[k], `${c.l} ${k}`).toBeGreaterThanOrEqual(Math.min(...anchors.map((x) => x[k])));
      for (const k of ["rent", "price", "desk", "pay"] as const)
        expect(c[k], `${c.l} ${k}`).toBeLessThanOrEqual(Math.max(...anchors.map((x) => x[k])));
      expect(c.rent).toBeGreaterThan(0);
      expect(c.price).toBeGreaterThan(0);
      expect(c.pay).toBeGreaterThan(0);
    }
    // Lviv is the dominant anchor for Ivano-Frankivsk: close to its values, not to Zurich/Bern's Swiss level.
    expect(u.rent).toBeLessThan(12);
    expect(b.rent).toBeGreaterThan(30);
  });

  it("allows looking at homes/offices in expanded towns, with a city-centre OSM map fallback and old saves loading", () => {
    const s = newGame(287, "mad", "ExpandedCo", 2012);
    s.savings += 2000;
    registerNow(s, "ExpandedCo", "llc");
    s.cash = 200_000;
    act(s, { t: "bank" });
    const city = ivano().id;
    expect(act(s, { t: "lookHomes", city })).toBe("");
    expect(s.homeLook).toContain(city);
    const rows = (s.homeMarket ?? []).filter((l) => l.city === city);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((l) => l.m2 > 0 && l.f > 0 && l.fr > 0 && l.cond > 0 && l.expires > s.day)).toBe(true);
    // expanded towns use the documented generic district fallback in the local business language (Ukrainian)
    expect(rows.some((l) => ["Центр", "Старе місто", "Спальні райони", "Околиці"].includes(l.area))).toBe(true);
    const map = renderToStaticMarkup(createElement(OsmMap, { city, seed: "x", kind: "home" }));
    expect(map).toContain("tile.openstreetmap.org/13/");
    expect(map).not.toContain("tile.openstreetmap.org/18/");
    expect(map).toContain("Ivano-Frankivsk");
    // old save with a curated city still loads and keeps its neighbourhood/market data
    const old = deserialize(serialize(JSON.parse(JSON.stringify(s))));
    expect(old.home.city).toBe(s.home.city);
    expect(cityById("krk").l).toBe("Kraków");
    // starting a game in an expanded town works
    const game = newGame(1, city);
    expect(game.home.city).toBe(city);
  });

  it("shows expanded cities in the picker and translates the country/city UI", () => {
    const city = ivano().id;
    const en = renderToStaticMarkup(createElement(PlacePicker, { value: placeOfCity(city), all: false, onChange: () => {} }));
    expect(en).toContain("Ivano-Frankivsk");
    expect(en).toContain('aria-label="City"');
    setLang("es");
    const es = renderToStaticMarkup(createElement(PlacePicker, { value: placeOfCity(city), all: false, onChange: () => {} }));
    expect(es).toContain("Buscar países y ciudades");
    expect(es).toContain("Ivano-Frankivsk");
    expect(es).toContain("Ucrania");
  });
});
