// Themed OpenStreetMap Tile Layers & Custom SVG Pin Factory for Leaflet
import type L from "leaflet";

// Since 25 Sep 2026 CARTO serves raster basemaps only with an API key
// (free tier: carto.com/basemaps/apikey) — without it the tiles come back
// as "API KEY REQUIRED" placeholders.
const CARTO_API_KEY = process.env.NEXT_PUBLIC_CARTO_API_KEY?.trim() ?? "";
const withCartoKey = (url: string) =>
  CARTO_API_KEY ? `${url}?key=${encodeURIComponent(CARTO_API_KEY)}` : url;

export const MAP_TILES = {
  light: {
    url: withCartoKey(
      "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png"
    ),
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  dark: {
    url: withCartoKey(
      "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
    ),
    attribution:
      '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
} as const;

export const OSRM_POLYLINE_STYLES = {
  active: {
    color: "#0B5D51",
    weight: 4.5,
    opacity: 0.95,
    lineCap: "round" as const,
    lineJoin: "round" as const,
  },
  inactive: {
    color: "#64748B",
    weight: 3,
    opacity: 0.45,
    dashArray: "6 8",
  },
};

export type MarkerCategory = "flight" | "stay" | "drive" | "activity";

const MARKER_URLS: Record<MarkerCategory, string> = {
  flight: "/map-markers/pin-flight.svg",
  stay: "/map-markers/pin-stay.svg",
  drive: "/map-markers/pin-drive.svg",
  activity: "/map-markers/pin-activity.svg",
};

/** True when lat/lng can safely be passed to Leaflet without NaN crashes. */
export function isValidCoord(lat: unknown, lng: unknown): boolean {
  if (lat == null || lng == null || lat === "" || lng === "") return false;
  const la = Number(lat);
  const ln = Number(lng);
  return (
    Number.isFinite(la) &&
    Number.isFinite(ln) &&
    la >= -90 &&
    la <= 90 &&
    ln >= -180 &&
    ln <= 180
  );
}

/**
 * Creates a crisp numbered SVG map marker matching the 2026 Topographic Editorial design.
 */
export function createTripMarkerIcon(
  leaflet: typeof L,
  category: MarkerCategory,
  stopNumber?: number,
  draft = false
) {
  const badgeHtml =
    stopNumber !== undefined
      ? `<span style="position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#112224;color:#FAF8F5;font:600 10px/18px ui-monospace,monospace;text-align:center;border:1.5px solid #FAF8F5;">${stopNumber}</span>`
      : "";

  const draftBadgeHtml = draft
    ? `<span title="Draft" style="position:absolute;bottom:2px;right:-2px;width:10px;height:10px;border-radius:999px;background:#F59E0B;border:1.5px solid #FAF8F5;"></span>`
    : "";

  const filterCss = draft
    ? "filter:grayscale(0.65) opacity(0.75) drop-shadow(0 3px 5px rgba(17,34,36,0.2));"
    : "filter:drop-shadow(0 4px 6px rgba(17,34,36,0.24));";

  return leaflet.divIcon({
    className: "trip-custom-marker",
    html: `<div style="position:relative;width:36px;height:44px;${filterCss}">
      <img src="${MARKER_URLS[category]}" width="36" height="44" alt="${category}" style="display:block;" />
      ${badgeHtml}
      ${draftBadgeHtml}
    </div>`,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38],
  });
}

/**
 * Cluster marker badge using /map-markers/pin-cluster.svg + count overlay,
 * so dense areas (Edinburgh, Isle of Skye) stay clean at low zoom levels.
 */
export function createClusterMarkerIcon(leaflet: typeof L, count: number) {
  return leaflet.divIcon({
    className: "trip-cluster-marker",
    html: `<div style="position:relative;width:42px;height:42px;display:flex;align-items:center;justify-content:center;filter:drop-shadow(0 4px 10px rgba(11,93,81,0.34));cursor:pointer;">
      <img src="/map-markers/pin-cluster.svg" width="42" height="42" alt="" style="position:absolute;inset:0;width:42px;height:42px;display:block;" />
      <span style="position:relative;color:#FAF8F5;font:700 13px/1 ui-monospace,monospace;letter-spacing:-0.02em;">${count}</span>
    </div>`,
    iconSize: [42, 42],
    iconAnchor: [21, 21],
    popupAnchor: [0, -20],
  });
}
