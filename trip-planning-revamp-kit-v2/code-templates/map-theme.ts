// Themed OpenStreetMap Tile Layers & Custom SVG Pin Factory for Leaflet
import type L from "leaflet";

export const MAP_TILES = {
  light: {
    url: "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
  },
  dark: {
    url: "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png",
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attributions">CARTO</a>',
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

/**
 * Creates a crisp numbered SVG map marker matching the 2026 Topographic Editorial design.
 */
export function createTripMarkerIcon(
  leaflet: typeof L,
  category: MarkerCategory,
  stopNumber?: number
) {
  const badgeHtml =
    stopNumber !== undefined
      ? `<span style="position:absolute;top:-4px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:999px;background:#112224;color:#FAF8F5;font:600 10px/18px ui-monospace,monospace;text-align:center;border:1.5px solid #FAF8F5;">${stopNumber}</span>`
      : "";

  return leaflet.divIcon({
    className: "trip-custom-marker",
    html: `<div style="position:relative;width:36px;height:44px;filter:drop-shadow(0 4px 6px rgba(17,34,36,0.22));">
      <img src="${MARKER_URLS[category]}" width="36" height="44" alt="${category}" style="display:block;" />
      ${badgeHtml}
    </div>`,
    iconSize: [36, 44],
    iconAnchor: [18, 42],
    popupAnchor: [0, -38],
  });
}
