// [#270] Offline OpenStreetMap building snapshots: footprint math, deterministic building anchors, map card, fallback and translations.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it } from "vitest";
import { newGame } from "../engine";
import { registerNow } from "../engine/incorporation";
import { OSM_CITIES, footprintM2, osmBuilding, pickOsmBuilding } from "../engine/data/osm";
import { makeListing } from "../engine/offices";
import { makeHomeListing } from "../engine/homes";
import { deserialize, serialize } from "../engine";
import { setLang } from "../i18n";
import { OsmMap } from "./OsmMap";
import { Market } from "./screens/Life";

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

function setup(seed = 270) {
  const s = newGame(seed, "mad", "Co", 2012);
  s.savings += 2000;
  registerNow(s, "Co", "llc");
  s.cash = 100_000;
  return s;
}
afterEach(() => setLang("en"));

describe("[#270] OSM buildings and offline maps", () => {
  it("has real bundled building footprints for featured cities and computes area with local projection", () => {
    expect(Object.keys(OSM_CITIES).length).toBeGreaterThanOrEqual(12);
    expect(OSM_CITIES.bcn.buildings.length).toBeGreaterThanOrEqual(4);
    expect(OSM_CITIES.mad.buildings.length).toBeGreaterThanOrEqual(4);
    const b = OSM_CITIES.bcn.buildings[0];
    expect(b.pts.length).toBeGreaterThanOrEqual(4);
    const fp = footprintM2(b.pts);
    expect(fp).toBeGreaterThan(20);
    expect(fp).toBeLessThan(100_000);
    const rect: [number, number][] = [
      [41.4, 2.1],
      [41.4, 2.1001],
      [41.4001, 2.1001],
      [41.4001, 2.1],
    ];
    const area = footprintM2(rect);
    expect(area).toBeGreaterThan(80);
    expect(area).toBeLessThan(100);
    const picked = pickOsmBuilding("bcn", "listing-1", "office")!;
    expect(picked.id).toBe(pickOsmBuilding("bcn", "listing-1", "office")!.id);
    expect(OSM_CITIES.bcn.buildings.some((x) => x.id === picked.id)).toBe(true);
  });

  it("anchors new office and home listings to a real building id and keeps old saves loading", () => {
    const s = setup();
    const ol = makeListing(s, "bcn", "office"),
      hl = makeHomeListing(s, "bcn");
    expect(ol.osmId && osmBuilding("bcn", ol.osmId)).toBeTruthy();
    expect(hl.osmId && osmBuilding("bcn", hl.osmId)).toBeTruthy();
    const copy = JSON.parse(JSON.stringify(s));
    delete copy.officeMarket[0]?.osmId;
    const old = deserialize(serialize(copy));
    expect(old.day).toBe(s.day);
    expect(pickOsmBuilding("bcn", "old-listing", "office")).toBeTruthy();
  });

  it("renders an accessible inline SVG map with attribution and text alternative, plus a no-map fallback", () => {
    const html = renderToStaticMarkup(createElement(OsmMap, { city: "bcn", seed: "x", area: "Eixample", kind: "office" }));
    for (const text of [
      'role="img"',
      'aria-label="Map of',
      "<svg",
      "<polygon",
      "tile.openstreetmap.org/18/",
      "Open map on OpenStreetMap",
      "https://www.openstreetmap.org/?mlat=",
      "Street view ↗",
      "google.com/maps/@?api=1&amp;map_action=pano",
      "footprint",
      "data-osm-map",
    ])
      expect(html, text).toContain(text);
    const fallback = renderToStaticMarkup(createElement(OsmMap, { city: "zzz", seed: "x", kind: "home" }));
    expect(fallback).toContain("Map coordinates unavailable for this city.");
    expect(fallback).not.toContain("<svg");
    const cityMap = renderToStaticMarkup(createElement(OsmMap, { city: "kiv", seed: "x", kind: "home" }));
    expect(cityMap).toContain("tile.openstreetmap.org/13/");
    expect(cityMap).not.toContain("tile.openstreetmap.org/18/");
    setLang("es");
    const es = renderToStaticMarkup(createElement(OsmMap, { city: "bcn", seed: "x", kind: "office" }));
    expect(es).toContain("Mapa de");
    expect(es).toContain("Abrir mapa en OpenStreetMap");
  });

  it("shows a map for old-save market listings that have no osmId", () => {
    const s = setup(271);
    s.homeMarket = [
      {
        id: "old-listing",
        type: "flat",
        city: "bcn",
        area: "Eixample",
        m2: 75,
        cond: 70,
        f: 1,
        fr: 1,
        sale: true,
        expires: s.day + 30,
      },
    ];
    const html = renderToStaticMarkup(createElement(Market, { s }));
    expect(html).toContain("data-osm-map");
    expect(html).toContain("tile.openstreetmap.org/18/");
  });
});
