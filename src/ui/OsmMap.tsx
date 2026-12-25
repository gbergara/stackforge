// [#270] OpenStreetMap location card: real OSM raster tiles with a local SVG fallback and real building context.
import { fmtN } from "../engine";
import { CITY_COORDS } from "../engine/data/cityCoords";
import { cityById } from "../engine/data/offices";
import { OSM_SNAPSHOT, buildingAddress, footprintM2, osmBuilding, osmCity, pickOsmBuilding, type OsmBuilding } from "../engine/data/osm";
import { tr, tx } from "../i18n";

function buildingType(t?: string): string {
  switch (t) {
    case "apartments":
      return tr("apartments");
    case "residential":
      return tr("residential");
    case "house":
      return tr("house");
    case "office":
      return tr("office");
    case "commercial":
      return tr("commercial");
    case "retail":
      return tr("retail");
    case "hotel":
      return tr("hotel");
    case "public":
      return tr("public building");
    case "civic":
      return tr("civic building");
    default:
      return tr("building");
  }
}

const TILE = 256,
  ZOOM = 18;
function tilePos(lat: number, lon: number, zoom = ZOOM) {
  const n = 2 ** zoom,
    x = ((lon + 180) / 360) * n,
    rad = (lat * Math.PI) / 180,
    y = ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * n,
    xt = Math.floor(x),
    yt = Math.floor(y),
    px = (x - xt) * TILE,
    py = (y - yt) * TILE;
  return {
    startX: px < TILE / 2 ? xt - 1 : xt,
    startY: py < TILE / 2 ? yt - 1 : yt,
    offX: (xt - (px < TILE / 2 ? xt - 1 : xt)) * TILE + px,
    offY: (yt - (py < TILE / 2 ? yt - 1 : yt)) * TILE + py,
  };
}

export function OsmMap({
  city,
  seed,
  area,
  kind = "office",
  osmId,
  compact = false,
}: {
  city: string;
  seed: string;
  area?: string;
  kind?: "office" | "home";
  osmId?: string;
  compact?: boolean;
}) {
  const c = osmCity(city),
    b = c ? (osmBuilding(city, osmId) ?? pickOsmBuilding(city, seed, kind)) : null;
  if (!b) {
    const coord = CITY_COORDS[city];
    if (!coord)
      return (
        <div className="osmcard nomap" data-osm-map="">
          <span className="small muted">{tr("Map coordinates unavailable for this city.")}</span>
        </div>
      );
    const [lat0, lon0] = coord,
      tp = tilePos(lat0, lon0, 13),
      open = `https://www.openstreetmap.org/?mlat=${lat0.toFixed(5)}&mlon=${lon0.toFixed(5)}#map=13/${lat0.toFixed(5)}/${lon0.toFixed(5)}`,
      title = tx(cityById(city).l);
    return (
      <div className={"osmcard" + (compact ? " compact" : "")} data-osm-map="">
        <div className="osm-layout">
          <a
            className="osm-mapwrap"
            href={open}
            target="_blank"
            rel="noreferrer noopener"
            aria-label={tr("Open map on OpenStreetMap")}
            title={tr("Open map on OpenStreetMap")}
          >
            <svg className="osm-svg" viewBox="0 0 210 132" role="img" aria-label={tr("Map of {{city}}", { city: title })}>
              <rect x="0" y="0" width="210" height="132" rx="10" className="osm-bg" />
            </svg>
            <div className="osm-tiles" aria-hidden="true">
              <div className="osm-tilegrid" style={{ left: `calc(50% - ${tp.offX}px)`, top: `calc(50% - ${tp.offY}px)` }}>
                {[0, 1].flatMap((dy) =>
                  [0, 1].map((dx) => (
                    <img
                      key={`${dx}-${dy}`}
                      src={`https://tile.openstreetmap.org/13/${tp.startX + dx}/${tp.startY + dy}.png`}
                      alt=""
                      loading="lazy"
                      width={TILE}
                      height={TILE}
                      style={{ left: dx * TILE, top: dy * TILE }}
                      onError={(ev) => {
                        ev.currentTarget.style.display = "none";
                      }}
                    />
                  )),
                )}
              </div>
              <span className="osm-pin" />
            </div>
          </a>
          <div className="stack osm-body" style={{ gap: 3, minWidth: 0, flex: 1 }}>
            <span className="osm-eyebrow">{tr("Location")}</span>
            <b className="osm-title">{title}</b>
            <span className="small muted">
              {area ? `${tx(area)} · ` : ""}
              {tr("City map · detailed building snapshot not bundled")}
            </span>
            <span className="osm-links">
              <a
                href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat0.toFixed(5)},${lon0.toFixed(5)}`}
                target="_blank"
                rel="noreferrer noopener"
              >
                {tr("Street view ↗")}
              </a>
            </span>
          </div>
        </div>
      </div>
    );
  }
  if (!c)
    return (
      <div className="osmcard nomap" data-osm-map="">
        <span className="small muted">{tr("Map coordinates unavailable for this city.")}</span>
      </div>
    );
  const lat0 = b.pts.reduce((a, p) => a + p[0], 0) / b.pts.length,
    lon0 = b.pts.reduce((a, p) => a + p[1], 0) / b.pts.length;
  // Local SVG fallback: building footprints near the chosen building, centred and scaled to fill the frame.
  const kLat = 111_320,
    kLon = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  const xy = (p: [number, number]): [number, number] => [(p[1] - lon0) * kLon, -(p[0] - lat0) * kLat];
  const near = c.buildings.filter((x) => {
    if (x.id === b.id) return true;
    const xs = x.pts.map((p) => (p[1] - lon0) * kLon),
      ys = x.pts.map((p) => -(p[0] - lat0) * kLat);
    return Math.hypot(xs.reduce((a, v) => a + v, 0) / xs.length, ys.reduce((a, v) => a + v, 0) / ys.length) <= 180;
  });
  const ptsM = near.flatMap((x) => x.pts.map(xy));
  const xs = ptsM.map((p) => p[0]),
    ys = ptsM.map((p) => p[1]);
  let minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const cx = (minX + maxX) / 2,
    cy = (minY + maxY) / 2,
    halfW = Math.max(55, (maxX - minX) / 2 + 12),
    halfH = Math.max(42, (maxY - minY) / 2 + 10);
  minX = cx - halfW;
  maxX = cx + halfW;
  minY = cy - halfH;
  maxY = cy + halfH;
  const w = 210,
    h = 132,
    scale = Math.min(w / (maxX - minX), h / (maxY - minY)),
    ox = (w - (maxX - minX) * scale) / 2,
    oy = (h - (maxY - minY) * scale) / 2;
  const points = (bb: OsmBuilding) =>
    bb.pts
      .map((p) => {
        const [x, y] = xy(p);
        return `${(ox + (x - minX) * scale).toFixed(1)},${(oy + (y - minY) * scale).toFixed(1)}`;
      })
      .join(" ");
  const fp = Math.round(footprintM2(b.pts));
  const type = buildingType(b.type);
  const addr = buildingAddress(b);
  const title = addr || b.name || tr("{{type}} in {{place}}", { type, place: tx(area ?? city) });
  const tp = tilePos(lat0, lon0, ZOOM);
  const alt = tr("Map of {{city}}{{area}}: {{label}} ({{type}}, {{m2}} m² footprint{{v0}}{{v1}}), source OpenStreetMap {{date}}.", {
    city: tx(city),
    area: area ? `, ${tx(area)}` : "",
    label: tx(title),
    type,
    m2: fmtN(fp),
    v0: b.levels ? tr(", {{n}} floors", { n: b.levels }) : "",
    v1: b.year ? tr(", built {{y}}", { y: b.year }) : "",
    date: OSM_SNAPSHOT,
  });
  return (
    <div className={"osmcard" + (compact ? " compact" : "")} data-osm-map="">
      <div className="osm-layout">
        <a
          className="osm-mapwrap"
          href={`https://www.openstreetmap.org/?mlat=${lat0.toFixed(5)}&mlon=${lon0.toFixed(5)}#map=19/${lat0.toFixed(5)}/${lon0.toFixed(5)}`}
          target="_blank"
          rel="noreferrer noopener"
          aria-label={tr("Open map on OpenStreetMap")}
          title={tr("Open map on OpenStreetMap")}
        >
          <svg className="osm-svg" viewBox={`0 0 ${w} ${h}`} role="img" aria-label={alt}>
            <rect x="0" y="0" width={w} height={h} rx="10" className="osm-bg" />
            {near.map((x) => (
              <polygon key={x.id} points={points(x)} className={x.id === b.id ? "osm-b osmore" : "osm-b"} />
            ))}
          </svg>
          <div className="osm-tiles" aria-hidden="true">
            <div className="osm-tilegrid" style={{ left: `calc(50% - ${tp.offX}px)`, top: `calc(50% - ${tp.offY}px)` }}>
              {[0, 1].flatMap((dy) =>
                [0, 1].map((dx) => (
                  <img
                    key={`${dx}-${dy}`}
                    src={`https://tile.openstreetmap.org/${ZOOM}/${tp.startX + dx}/${tp.startY + dy}.png`}
                    alt=""
                    loading="lazy"
                    width={TILE}
                    height={TILE}
                    style={{ left: dx * TILE, top: dy * TILE }}
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                )),
              )}
            </div>
            <span className="osm-pin" />
          </div>
        </a>
        <div className="stack osm-body" style={{ gap: 3, minWidth: 0, flex: 1 }}>
          <span className="osm-eyebrow">{tr("Address")}</span>
          <b className="osm-title">{tx(title)}</b>
          {b.name && addr && <span className="small">{tx(b.name)}</span>}
          <span className="small muted">
            {area ? `${tx(area)} · ` : ""}
            {type} · {fmtN(fp)} m² {tr("footprint")}
          </span>
          <span className="small muted">
            {b.levels ? tr("{{n}} floors", { n: b.levels }) : tr("Floors not tagged")}
            {b.year ? ` · ${tr("built {{y}}", { y: b.year })}` : ""}
          </span>
          <span className="osm-links">
            <a
              href={`https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${lat0.toFixed(5)},${lon0.toFixed(5)}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              {tr("Street view ↗")}
            </a>
          </span>
        </div>
      </div>
    </div>
  );
}
