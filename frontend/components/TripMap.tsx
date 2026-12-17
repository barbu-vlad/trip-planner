"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Card, Tabs } from "@heroui/react";
import { useMediaQuery } from "@/lib/useMediaQuery";
import { SharedElementTransition } from "react-aria-components";
import { Skeleton } from "@/components/Skeleton";
import { useTripData } from "../lib/useTripData";
import { api, API_BASE } from "@/lib/api";
import { StatusFilterChips } from "./StatusFilterChips";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import { fmtDate, money, tripDateLabel } from "../lib/types";
import { useTrip } from "../lib/trip";
import { useAuth } from "../lib/auth";
import { seedAssistant } from "../lib/assistantBus";
import { useMapFocus } from "../lib/mapFocusBus";
import Reveal from "./Reveal";
import { Icon, faSvg, type IconName } from "./Icon";
import { bulletMeta } from "./TimelineBullet";

import { AIRPORT } from "@/lib/useRouteLegs";
import { MAP_TILES, createTripMarkerIcon } from "@/lib/map-theme";
import { orderDayItems } from "@/lib/dayRoute";
import { resolveFlightArcs, type FlightArc } from "@/lib/flightArc";

interface LegInfo {
  from: string;
  to: string;
  km: number;
  minutes: number;
  /** ISO date of the day this leg belongs to (null when undated). */
  day: string | null;
  /** Lat/lng pairs of this leg's geometry (for click-to-highlight). */
  coords: [number, number][];
  /** Raw start/end waypoint coordinates — used for maps-app navigation links. */
  start: [number, number];
  end: [number, number];
}

/** Short "Sun 13 Dec" label for the day filter chips and popovers. */
const dayLabel = (d: string) =>
  new Date(d + "T00:00:00").toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

/** Great-circle distance between two [lat, lng] points, in km. Used to place
 *  the leg cut points along the route geometry by cumulative distance. */
const haversineKm = (a: [number, number], b: [number, number]) => {
  const R = 6371;
  const dLat = ((b[0] - a[0]) * Math.PI) / 180;
  const dLng = ((b[1] - a[1]) * Math.PI) / 180;
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a[0] * Math.PI) / 180) *
      Math.cos((b[0] * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
};

/** Deep links that start driving navigation for a leg in the major maps apps.
 *  Google Maps and Apple Maps accept explicit origin + destination; Waze's
 *  URL scheme only takes a destination, so it routes from the user's current
 *  position to the leg's endpoint. */
const navLinks = (leg: LegInfo) => {
  const [sLat, sLng] = leg.start;
  const [eLat, eLng] = leg.end;
  const dest = `${eLat},${eLng}`;
  const origin = `${sLat},${sLng}`;
  const to = encodeURIComponent(leg.to);
  return [
    {
      key: "google",
      label: "Google Maps",
      url: `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${dest}&travelmode=driving`,
    },
    {
      key: "apple",
      label: "Apple Maps",
      url: `https://maps.apple.com/?saddr=${origin}&daddr=${dest}&dirflg=d`,
    },
    {
      key: "waze",
      label: "Waze",
      // Documented Waze deep-link shape (developers.google.com/waze/deeplinks):
      // search by name (q) + navigate to the point (ll, comma URL-encoded).
      // The old undocumented `desc` param sent users through a broken
      // redirect chain onto the live-map directions page.
      url: `https://www.waze.com/ul?q=${to}&ll=${eLat}%2C${eLng}&navigate=yes`,
    },
  ];
};

/* ---------- Nearby points of interest (map click → top 5 within 200 m) ---------- */

interface NearbyPoi {
  name: string;
  type: string;
  lat: number;
  lng: number;
  distKm: number;
}

/** Map an OSM tag set to a friendly POI label, or null to ignore the element. */
function poiLabel(tags: Record<string, string | undefined>): string | null {
  if (tags.tourism && tags.tourism !== "yes") {
    const t = tags.tourism.replaceAll("_", " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (tags.historic && tags.historic !== "yes") {
    const t = tags.historic.replaceAll("_", " ");
    return t.charAt(0).toUpperCase() + t.slice(1);
  }
  if (tags.leisure === "park") return "Park";
  if (tags.leisure === "garden") return "Garden";
  if (tags.natural === "peak") return "Peak";
  if (tags.natural === "beach") return "Beach";
  if (tags.amenity === "theatre") return "Theatre";
  if (tags.amenity === "cinema") return "Cinema";
  if (tags.amenity === "airport" || tags.aeroway === "aerodrome") return "Airport";
  if (tags.amenity === "place_of_worship") {
    if (tags.religion === "christian") return "Church";
    if (tags.religion === "muslim") return "Mosque";
    if (tags.religion === "jewish") return "Synagogue";
    return "Place of worship";
  }
  return null;
}

/** Direct Overpass endpoints, used only when the backend /api/nearby proxy
 *  is unavailable. The main instance runs hot and 502s under load; the
 *  fallbacks are best-effort (kumi has been down at times). Note: some
 *  "public" instances answer 200 with an error page or an empty dataset —
 *  parseNearbyPois/fetch treat malformed JSON as failure, and an empty
 *  result from a broken instance is indistinguishable from "nothing here",
 *  which is why the backend proxy (with retries) is the primary path. */
const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

/** The Overpass query for notable POIs within `radius` metres of (lat, lng).
 *  `nwr` (nodes + ways + relations) matters: parks, airports and buildings
 *  are often mapped as areas (ways), so a nodes-only scan misses them;
 *  `out center` then provides representative coordinates for all three
 *  element types. */
function nearbyQuery(lat: number, lng: number, radius: number) {
  const around = `around:${radius},${lat},${lng}`;
  return (
    `[out:json][timeout:10];(` +
    `nwr["tourism"~"^(attraction|museum|viewpoint|artwork|gallery|zoo|theme_park|aquarium)$"](${around});` +
    `nwr["historic"~"^(monument|castle|fort|ruins|memorial|archaeological_site|city_gate|historic_buildings)$"](${around});` +
    `nwr["leisure"~"^(park|garden)$"](${around});` +
    `nwr["natural"~"^(peak|beach)$"](${around});` +
    `nwr["amenity"~"^(theatre|cinema|airport|place_of_worship)$"](${around});` +
    `nwr["aeroway"="aerodrome"](${around});` +
    `);out center 50;`
  );
}

/** Human label for a search radius in metres. */
const radiusLabel = (m: number) => (m >= 1000 ? `${m / 1000} km` : `${m} m`);

/**
 * Query the Overpass API for notable OSM points of interest within `radius`
 * metres of (lat, lng), dedupe by name, sort by distance and return the top
 * five. Primary path: the backend /api/nearby proxy, which retries Overpass
 * server-side (the public instance 502s under load) and caches results per
 * ~100 m cell. Direct endpoint calls are the fallback. Resolves [] when the
 * area really has nothing; resolves null only when every source failed
 * (502s, downtime) so the caller can tell the two cases apart.
 */
async function fetchNearbyPois(lat: number, lng: number, radius = 200): Promise<NearbyPoi[] | null> {
  // 1) Backend proxy — retries + cache live server-side.
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    const res = await fetch(
      `${API_BASE}/api/nearby?lat=${lat}&lng=${lng}&radius=${radius}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (res.ok) {
      const json = (await res.json()) as {
        elements?: {
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }[];
      };
      if (Array.isArray(json.elements)) return parseNearbyPois(json, lat, lng);
    }
  } catch {
    /* proxy unreachable — fall through to direct Overpass */
  }

  // 2) Direct endpoint fallback.
  const query = nearbyQuery(lat, lng, radius);
  for (const base of OVERPASS_ENDPOINTS) {
    // Hard client-side timeout — a stuck Overpass query must not leave the
    // popup on "Looking for places…" forever.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(`${base}?data=${encodeURIComponent(query)}`, {
        signal: controller.signal,
      });
      if (!res.ok) throw new Error(`overpass ${res.status}`);
      // Broken instances answer 200 with an HTML error page — res.json()
      // throws on those and the loop moves to the next endpoint.
      const json = (await res.json()) as {
        elements?: {
          type: string;
          lat?: number;
          lon?: number;
          center?: { lat: number; lon: number };
          tags?: Record<string, string>;
        }[];
      };
      return parseNearbyPois(json, lat, lng);
    } catch {
      // This endpoint failed/slow — try the next one.
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}

/** Dedupe named elements, map to friendly labels, sort by distance, top five.
 *  Nodes carry lat/lon directly; ways/relations get their center point. */
function parseNearbyPois(
  json: {
    elements?: {
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }[];
  },
  lat: number,
  lng: number
): NearbyPoi[] {
  const seen = new Set<string>();
  const pois: NearbyPoi[] = [];
  for (const el of json.elements ?? []) {
    const la = el.lat ?? el.center?.lat;
    const ln = el.lon ?? el.center?.lon;
    if (la == null || ln == null || !el.tags) continue;
    const name = el.tags.name || el.tags["name:en"];
    const type = poiLabel(el.tags);
    if (!name || !type) continue; // unnamed or uninteresting element
    const key = `${name.toLowerCase()}@${type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    pois.push({ name, type, lat: la, lng: ln, distKm: haversineKm([lat, lng], [la, ln]) });
  }
  return pois.sort((a, b) => a.distKm - b.distKm).slice(0, 5);
}

const NEARBY_LABEL = "200 m";

/**
 * The trip's Leaflet map. `embedded` renders it as the right-hand pane of the
 * split-screen itinerary workspace: no hero, day filter, stat cards or leg
 * accordions — just the edge-to-edge map, the place search and a compact
 * glass route-summary HUD. It also listens to the map-focus bus so hovering a
 * road-trip card in the timeline highlights & frames that leg.
 */
export default function TripMap({ embedded = false }: { embedded?: boolean }) {
  const { accommodations, transports, activities, flights, loading, refresh } = useTripData();
  const { trip, slug } = useTrip();
  const { canEdit } = useAuth();
  /** Only trip editors get the "add activity" affordances on the map. */
  const editable = canEdit(slug);
  const cur = trip?.currency || "RON";
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  /** One polyline per leg — drawn individually so the day filter can hide some. */
  const legLayersRef = useRef<L.Polyline[]>([]);
  /** Dotted flight arches (airport → airport) — redrawn when flights change. */
  const arcLayersRef = useRef<L.Polyline[]>([]);
  const legHighlightRef = useRef<L.Polyline | null>(null);
  const legPopupRef = useRef<L.Popup | null>(null);
  /** Every marker + the day(s) it belongs to + its coordinates, so the day
   *  filter can hide markers that have no event on the selected day. A
   *  marker also stays visible when a shown leg starts/ends at its
   *  coordinates (e.g. the airport, which has no date of its own). */
  const markerDaysRef = useRef<
    {
      marker: L.Marker;
      days: Set<string>;
      lat: number;
      lng: number;
      /** Draft/confirmed workflow state of the underlying item. */
      status?: string | null;
      /** Underlying item (for the popup status select) — undefined = airport. */
      entity?: "accommodations" | "activities" | "transports";
      id?: number;
    }[]
  >([]);
  const [legs, setLegs] = useState<LegInfo[]>([]);
  const [routing, setRouting] = useState(false);
  const [activeLeg, setActiveLeg] = useState<number | null>(null);
  /** Selected day filter: null = show all days. */
  const [dayFilter, setDayFilter] = useState<string | null>(null);
  /** Draft/confirmed filter — global store shared with itinerary & costs. */
  const statusFilter = useStatusFilter();
  const statusOk = useCallback(
    (st?: string | null) => passesStatusFilter(st, statusFilter),
    [statusFilter]
  );

  /* ---------- Map search + "add activity here" ---------- */
  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Guards against out-of-order debounced Nominatim responses. */
  const searchSeqRef = useRef(0);
  /** Temporary marker + popup for search results / clicked map points. */
  const tempMarkerRef = useRef<L.Marker | null>(null);
  const tempPopupRef = useRef<L.Popup | null>(null);
  /** Guards against out-of-order Overpass responses (rapid clicks). */
  const nearbySeqRef = useRef(0);

  /** Drop the temporary "add here" marker/popup (new search, new click…). */
  const clearTempPin = useCallback(() => {
    tempPopupRef.current?.remove();
    tempPopupRef.current = null;
    tempMarkerRef.current?.remove();
    tempMarkerRef.current = null;
  }, []);

  /**
   * Place a temporary pin at lat/lng with an "Add activity here" button
   * (editors only). Clicking it seeds the chat assistant with a ready-made
   * message — the user attaches photos/details there and confirms the
   * proposal card, which goes through the normal activities CRUD API.
   */
  const showAddHere = useCallback(
    (lat: number, lng: number, name?: string) => {
      const map = mapRef.current;
      if (!map) return;
      clearTempPin();
      const icon = L.divIcon({
        className: "",
        html: `<div class="trip-marker" style="background:#B06000">${faSvg("star", {
          size: 12,
        })}</div>`,
        iconSize: [30, 30],
        iconAnchor: [15, 15],
      });
      const marker = L.marker([lat, lng], { icon }).addTo(map);
      tempMarkerRef.current = marker;
      const label = (name || "").trim() || `Point ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      const popup = L.popup({ closeButton: true, offset: [0, -14], autoPanPadding: [40, 40] })
        .setLatLng([lat, lng])
        .setContent(`
          <strong>${escapeHtml(label)}</strong>
          ${name ? "" : `<br>${lat.toFixed(5)}, ${lng.toFixed(5)}`}
          <div data-nearby style="margin-top:6px;font-size:11px;opacity:.65">
            Looking for places within ${NEARBY_LABEL}…
          </div>
          ${
            editable
              ? `<div style="margin-top:8px"><button type="button" data-add-activity style="background:#B06000;color:#fff;border:none;border-radius:9999px;padding:6px 12px;font-size:12px;font-weight:600;cursor:pointer">➕ Add activity here</button></div>`
              : ""
          }
        `)
        .addTo(map);
      tempPopupRef.current = popup;
      const seed = (title: string, la: number, ln: number) => {
        seedAssistant(
          `Add an activity at "${title}" (lat ${la}, lng ${ln}). ` +
            "I can attach photos and add details right here — ask me for anything missing " +
            "(title, date, category, cost) before proposing it."
        );
        clearTempPin();
      };
      popup.getElement()?.querySelector("[data-add-activity]")?.addEventListener("click", () => {
        seed(label, lat, lng);
      });

      /* Nearby POIs: top 5 notable OSM points within 200 m, closest first.
         If the 200 m ring is genuinely empty, widen once to 600 m before
         giving up. Fills the [data-nearby] slot once Overpass answers; a
         newer click (bumped seq) makes this response stale so it's dropped. */
      const seq = ++nearbySeqRef.current;
      const runNearby = async (): Promise<{ pois: NearbyPoi[]; radius: number } | null> => {
        const near = await fetchNearbyPois(lat, lng, 200);
        if (near === null) return null; // every endpoint failed
        if (near.length) return { pois: near, radius: 200 };
        const wide = await fetchNearbyPois(lat, lng, 600);
        return wide === null ? { pois: [], radius: 200 } : { pois: wide, radius: 600 };
      };
      runNearby()
        .then((res) => {
          if (seq !== nearbySeqRef.current) return;
          const slot = popup.getElement()?.querySelector<HTMLElement>("[data-nearby]");
          if (!slot) return;
          if (res === null) {
            slot.innerHTML = `<span style="font-size:11px;opacity:.65">Nearby search unavailable.</span>`;
            return;
          }
          const { pois } = res;
          const scope = radiusLabel(res.radius);
          if (pois.length === 0) {
            slot.innerHTML = `<span style="font-size:11px;opacity:.65">No notable places within ${scope}.</span>`;
            return;
          }
          slot.style.opacity = "1";
          slot.innerHTML =
            `<div style="font-size:10px;font-weight:700;text-transform:uppercase;letter-spacing:.08em;opacity:.6">Nearby · ${scope}</div>` +
            pois
              .map(
                (p, i) =>
                  `<button type="button" data-poi="${i}" style="display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;margin-top:4px;padding:5px 8px;border:1px solid rgba(0,0,0,.12);border-radius:10px;background:rgba(0,0,0,.03);cursor:pointer;text-align:left;font-size:12px">
                     <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escapeHtml(p.name)} <span style="opacity:.6">· ${escapeHtml(p.type)}</span></span>
                     <span style="flex-shrink:0;opacity:.65;font-variant-numeric:tabular-nums">${
                       p.distKm < 1 ? `${Math.round(p.distKm * 1000)} m` : `${p.distKm.toFixed(1)} km`
                     }</span>
                   </button>`
              )
              .join("");
          slot.querySelectorAll<HTMLButtonElement>("[data-poi]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const p = pois[Number(btn.dataset.poi)];
              if (p) seed(p.name, p.lat, p.lng);
            });
          });
        })
        .catch(() => {
          if (seq !== nearbySeqRef.current) return;
          const slot = popup.getElement()?.querySelector("[data-nearby]");
          if (slot) slot.innerHTML = `<span style="font-size:11px;opacity:.65">Nearby search unavailable.</span>`;
        });
    },
    [clearTempPin, editable]
  );

  // The Leaflet click handler is registered once in the init effect; keep a
  // ref to the latest version so it sees current editable/showAddHere.
  const addHereRef = useRef(showAddHere);
  useEffect(() => {
    addHereRef.current = showAddHere;
  }, [showAddHere]);
  const editableRef = useRef(editable);
  useEffect(() => {
    editableRef.current = editable;
  }, [editable]);

  /**
   * Wire a marker popup's status select: draft ⇄ confirmed through the normal
   * CRUD API. The local marker registry + the marker's ring update instantly
   * (so the global status filter reacts without a remap); a failed request
   * rolls everything back.
   */
  const wirePopupStatus = useCallback(
    (marker: L.Marker, entity: "accommodations" | "activities" | "transports", id: number) => {
      marker.on("popupopen", () => {
        const sel = marker
          .getPopup()
          ?.getElement()
          ?.querySelector<HTMLSelectElement>("select[data-plan-status]");
        if (!sel) return;
        // Assignment (not addEventListener) — popupopen fires every time.
        sel.onchange = async () => {
          const next = sel.value as "draft" | "confirmed";
          const entry = markerDaysRef.current.find((m) => m.entity === entity && m.id === id);
          const prev = entry?.status ?? "confirmed";
          if (next === prev) return;
          const paint = (v: string) => {
            sel.style.color = v === "draft" ? "#475569" : "#047857";
            marker
              .getElement()
              ?.querySelector(".trip-marker")
              ?.classList.toggle("trip-marker-draft", v === "draft");
          };
          if (entry) entry.status = next;
          paint(next);
          try {
            await api.update(`/trips/${slug}/${entity}`, id, { plan_status: next });
            refresh();
          } catch {
            if (entry) entry.status = prev;
            sel.value = prev;
            paint(prev);
          }
        };
      });
    },
    [slug, refresh]
  );

  // Debounced geocoding via Nominatim (OpenStreetMap — the same data source
  // as the map tiles; keyless and CORS-enabled).
  useEffect(() => {
    const q = searchQ.trim();
    if (q.length < 3) {
      setHits([]);
      setSearching(false);
      return;
    }
    const seq = ++searchSeqRef.current;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&q=${encodeURIComponent(
            q
          )}`,
          { headers: { "Accept-Language": "en,ro" } }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: any[] = await res.json();
        if (seq !== searchSeqRef.current) return; // a newer query won
        setHits(
          data
            .filter((r) => r && r.lat != null && r.lon != null)
            .map((r) => ({
              name: String(r.name || String(r.display_name || "").split(",")[0] || "Place"),
              detail: String(r.display_name || ""),
              lat: Number(r.lat),
              lng: Number(r.lon),
            }))
        );
      } catch {
        if (seq === searchSeqRef.current) setHits([]);
      } finally {
        if (seq === searchSeqRef.current) setSearching(false);
      }
    }, 450);
    return () => window.clearTimeout(timer);
  }, [searchQ]);

  /** Search result picked: fly there and offer to add an activity. */
  const chooseHit = useCallback(
    (h: PlaceHit) => {
      setSearchOpen(false);
      setHits([]);
      setSearchQ(h.name);
      mapRef.current?.flyTo([h.lat, h.lng], 14, { duration: 0.8 });
      showAddHere(h.lat, h.lng, h.name);
    },
    [showAddHere]
  );

  /** Chronological list of the days that have legs, for the filter chips. */
  const days = useMemo(() => {
    const s = new Set<string>();
    for (const l of legs) if (l.day) s.add(l.day);
    return [...s].sort();
  }, [legs]);

  /* Mobile day filter: single-line horizontally scrollable row with edge
     fades that appear only when there is more content in that direction. */
  const dayFilterRef = useRef<HTMLDivElement>(null);
  const [dayFadeL, setDayFadeL] = useState(false);
  const [dayFadeR, setDayFadeR] = useState(false);
  const updateDayFades = () => {
    const el = dayFilterRef.current;
    if (!el) return;
    setDayFadeL(el.scrollLeft > 4);
    setDayFadeR(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };
  useEffect(() => {
    updateDayFades();
    window.addEventListener("resize", updateDayFades);
    return () => window.removeEventListener("resize", updateDayFades);
  }, [days.length, dayFilter]);

  const visibleLegs = useMemo(
    () => (dayFilter ? legs.filter((l) => l.day === dayFilter) : legs),
    [legs, dayFilter]
  );

  /** Legs grouped by day for the accordion list — dates ascending, any
   *  undated leg in a trailing "Undated stops" group. Respects the day
   *  filter (a selected day yields a single group). */
  const legGroups = useMemo(() => {
    const m = new Map<string | null, LegInfo[]>();
    for (const l of visibleLegs) {
      const k = l.day;
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(l);
    }
    return [...m.entries()].sort((a, b) => {
      if (!a[0]) return 1;
      if (!b[0]) return -1;
      return a[0].localeCompare(b[0]);
    });
  }, [visibleLegs]);

  /** Accordion: only one day group open at a time. */
  const [openDay, setOpenDay] = useState<string | null>(null);
  // Desktop (lg+): the day groups render as tabs instead of accordions.
  const isDesktop = useMediaQuery("(min-width: 1024px)");
  const accInitRef = useRef(false);
  // First data arrival: open the first group (or the filtered day) once.
  useEffect(() => {
    if (!accInitRef.current && legGroups.length > 0) {
      accInitRef.current = true;
      setOpenDay(dayFilter ?? legGroups[0][0]);
    }
  }, [legGroups, dayFilter]);
  // Switching the day filter opens that day's group.
  useEffect(() => {
    if (dayFilter) setOpenDay(dayFilter);
  }, [dayFilter]);

  // Dotted flight arches: airport names/codes come from each flight's route
  // text and are resolved via Nominatim (cached in localStorage — see
  // lib/flightArc). Endpoints deliberately do NOT join the map's fitBounds
  // set — the default view stays focused on the destination (where the
  // stay/activity dots are), the arch just reaches out toward the origin.
  const [flightArcs, setFlightArcs] = useState<FlightArc[]>([]);
  useEffect(() => {
    if (!flights.length) {
      setFlightArcs([]);
      return;
    }
    let cancelled = false;
    void resolveFlightArcs(flights).then((arcs) => {
      if (!cancelled) setFlightArcs(arcs);
    });
    return () => {
      cancelled = true;
    };
  }, [flights]);

  // useMemo keeps the array identity stable; without it every render creates
  // a new array, which re-triggers the routing effect in an infinite loop.
  const stays = useMemo(
    () =>
      [...accommodations].sort((a, b) =>
        (a.check_in || "").localeCompare(b.check_in || "")
      ),
    [accommodations]
  );

  useEffect(() => {
    if (loading || !mapEl.current || mapRef.current) return;

    const map = L.map(mapEl.current, { zoomControl: false })
      .setView([57.0, -5.0], 6);
    mapRef.current = map;
    markerDaysRef.current = [];
    // Bottom-right so the zoom buttons never sit under the search overlay.
    L.control.zoom({ position: "bottomright" }).addTo(map);

    // Click anywhere on the map (editors only) → temporary pin with the
    // "Add activity here" button. Leaflet doesn't fire click after a drag,
    // so panning never drops a pin by accident.
    map.on("click", (e: L.LeafletMouseEvent) => {
      if (!editableRef.current) return;
      addHereRef.current(e.latlng.lat, e.latlng.lng);
    });

    // CartoDB Voyager (light) / Dark Matter (dark) — swapped live when the
    // theme flips, so the map always matches the page palette.
    const isDark = () =>
      document.documentElement.classList.contains("dark") ||
      document.documentElement.getAttribute("data-theme") === "dark";
    const tile = L.tileLayer(isDark() ? MAP_TILES.dark.url : MAP_TILES.light.url, {
      maxZoom: 19,
      attribution: isDark() ? MAP_TILES.dark.attribution : MAP_TILES.light.attribution,
    }).addTo(map);
    const themeObserver = new MutationObserver(() => {
      const dark = isDark();
      tile.setUrl(dark ? MAP_TILES.dark.url : MAP_TILES.light.url);
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "data-theme"],
    });

    const bounds = L.latLngBounds([]);

    // Airport pin: the kit's flight marker.
    const airportIcon = createTripMarkerIcon(L, "flight");
    // Note: bindPopup() returns the Popup at runtime (the .d.ts wrongly says
    // `this`), so the marker must be captured before binding.
    const airportMarker = L.marker([AIRPORT.lat, AIRPORT.lng], { icon: airportIcon }).addTo(map);
    airportMarker.bindPopup(`<strong>${AIRPORT.name}</strong><br>Departure / return point`);
    // Undated marker: hidden while a day filter is active.
    markerDaysRef.current.push({
      marker: airportMarker,
      days: new Set(),
      lat: AIRPORT.lat,
      lng: AIRPORT.lng,
      // The airport is a fixed point of the plan — never a draft.
      status: "confirmed",
    });
    bounds.extend([AIRPORT.lat, AIRPORT.lng]);

    // Group stays that share the same coordinates (e.g. first and last night
    // at the same place) so they render as one marker showing every number
    // instead of stacking markers on top of each other.
    const stayGroups = new Map<
      string,
      { lat: number; lng: number; indices: number[] }
    >();
    stays.forEach((s, i) => {
      if (s.lat == null || s.lng == null) return;
      const key = `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`;
      const g = stayGroups.get(key);
      if (g) g.indices.push(i);
      else stayGroups.set(key, { lat: s.lat, lng: s.lng, indices: [i] });
    });

    for (const g of stayGroups.values()) {
      const numbers = g.indices.map((i) => i + 1);
      const groupStatus = stays[g.indices[0]].plan_status;
      // Numbered stay pin (first stop number; the popup still lists every
      // stay sharing the location).
      const icon = createTripMarkerIcon(L, "stay", numbers[0], groupStatus === "draft");
      const popup = g.indices
        .map((i) => {
          const s = stays[i];
          return `
            <strong>${i + 1}. ${s.name}</strong><br>
            ${s.location || ""}<br>
            ${fmtDate(s.check_in)} → ${fmtDate(s.check_out)}<br>
            ${money(s.cost_ron, cur)} · ${s.nights} night(s)
            ${s.booking_url ? `<br><a href="${s.booking_url}" target="_blank">Booking site ${faSvg("external", { size: 10, inline: true })}</a>` : ""}
          `;
        })
        .join("<hr>");
      const firstStay = stays[g.indices[0]];
      const stayMarker = L.marker([g.lat, g.lng], { icon }).addTo(map);
      stayMarker.bindPopup(
        popup + statusSelectHtml("accommodations", firstStay.id, firstStay.plan_status, editableRef.current)
      );
      // A stay marker belongs to EVERY day of the stay, arrival through
      // departure day inclusive — not just check-in/check-out: on a middle
      // night the day's route can still end at this stay (its next waypoint
      // is the check-out), and the marker must not disappear then.
      const stayDays = new Set<string>();
      for (const i of g.indices) {
        const s = stays[i];
        if (s.check_in && s.check_out) {
          const d = new Date(s.check_in + "T00:00:00");
          const end = new Date(s.check_out + "T00:00:00");
          while (d <= end) {
            stayDays.add(
              `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
                d.getDate()
              ).padStart(2, "0")}`
            );
            d.setDate(d.getDate() + 1);
          }
        } else {
          if (s.check_in) stayDays.add(s.check_in);
          if (s.check_out) stayDays.add(s.check_out);
        }
      }
      markerDaysRef.current.push({
        marker: stayMarker,
        days: stayDays,
        lat: g.lat,
        lng: g.lng,
        status: groupStatus,
        entity: "accommodations",
        id: firstStay.id,
      });
      wirePopupStatus(stayMarker, "accommodations", firstStay.id);
      bounds.extend([g.lat, g.lng]);
    }

    for (const act of activities) {
      if (act.lat == null || act.lng == null) continue;
      // Same bullet icon + tint as the itinerary rail: nature → green
      // mountain, sight → fuchsia compass, transport → cyan car, else orange pin.
      const icon = createTripMarkerIcon(L, "activity", undefined, act.plan_status === "draft");
      const actMarker = L.marker([act.lat, act.lng], { icon }).addTo(map);
      actMarker.bindPopup(
        `<strong>${act.title}</strong><br>${act.description || ""}${
          fmtDate(act.activity_date) !== "—"
            ? "<br>" + fmtDate(act.activity_date)
            : ""
        }${statusSelectHtml("activities", act.id, act.plan_status, editableRef.current)}`
      );
      markerDaysRef.current.push({
        marker: actMarker,
        days: act.activity_date ? new Set([act.activity_date]) : new Set(),
        lat: act.lat,
        lng: act.lng,
        status: act.plan_status,
        entity: "activities",
        id: act.id,
      });
      wirePopupStatus(actMarker, "activities", act.id);
      bounds.extend([act.lat, act.lng]);
    }

    for (const t of transports) {
      if (t.lat == null || t.lng == null) continue;
      // Same bullet icon + tint as the itinerary rail: taxi/ferry/train/bus
      // each get their own glyph and colour, cars stay cyan.
      const icon = createTripMarkerIcon(L, "drive", undefined, t.plan_status === "draft");
      const trMarker = L.marker([t.lat, t.lng], { icon }).addTo(map);
      trMarker.bindPopup(
        `<strong>${t.title}</strong><br>${t.description || ""}${
          fmtDate(t.transport_date) !== "—"
            ? "<br>" + fmtDate(t.transport_date)
            : ""
        }${statusSelectHtml("transports", t.id, t.plan_status, editableRef.current)}`
      );
      markerDaysRef.current.push({
        marker: trMarker,
        days: t.transport_date ? new Set([t.transport_date]) : new Set(),
        lat: t.lat,
        lng: t.lng,
        status: t.plan_status,
        entity: "transports",
        id: t.id,
      });
      wirePopupStatus(trMarker, "transports", t.id);
      bounds.extend([t.lat, t.lng]);
    }

    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40] });
    return () => themeObserver.disconnect();
  }, [loading, activities, transports, stays]);

  // Keep Leaflet's internal size in sync with the container. On mobile the
  // browser UI showing/hiding changes the viewport (and thus h-[60vh]);
  // without this, layers and popups can drift out of alignment until reload.
  useEffect(() => {
    const el = mapEl.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => mapRef.current?.invalidateSize());
    ro.observe(el);
    return () => ro.disconnect();
  }, [loading]);

  // Day filter: hide every marker that has no event on the selected day —
  // only that day's route, stops and activities stay on the map. Two extra
  // visibility rules keep destinations from vanishing mid-route:
  //   • stays belong to every day of the stay (handled above), and
  //   • any marker that is the start/end of a leg shown for the day stays
  //     visible — e.g. the airport, which ends the final day's route but
  //     has no date of its own.
  // (Leaflet has no marker.setVisible — visibility is add/remove from the map.)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    for (const { marker, days, lat, lng, status } of markerDaysRef.current) {
      let show =
        passesStatusFilter(status, statusFilter) &&
        (!dayFilter || days.has(dayFilter));
      if (!show && dayFilter)
        show = visibleLegs.some(
          (l) =>
            (Math.abs(l.start[0] - lat) < 1e-5 && Math.abs(l.start[1] - lng) < 1e-5) ||
            (Math.abs(l.end[0] - lat) < 1e-5 && Math.abs(l.end[1] - lng) < 1e-5)
        );
      const onMap = map.hasLayer(marker);
      if (show && !onMap) marker.addTo(map);
      else if (!show && onMap) marker.remove();
    }
  }, [dayFilter, statusFilter, loading, visibleLegs]);

  // Dotted flight arches. Trip-level context like the airport pin: hidden
  // while a day filter is active, and filtered by the flight's own
  // draft/confirmed status. Non-interactive so map clicks still drop pins.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loading) return;
    for (const l of arcLayersRef.current) l.remove();
    arcLayersRef.current = [];
    if (dayFilter) return;
    const color = bulletMeta("flight").color;
    for (const arc of flightArcs) {
      if (!passesStatusFilter(arc.status, statusFilter)) continue;
      const line = L.polyline(arc.points, {
        color,
        weight: 2,
        opacity: 0.7,
        dashArray: "2 9",
        lineCap: "round",
        interactive: false,
      }).addTo(map);
      arcLayersRef.current.push(line);
    }
  }, [flightArcs, dayFilter, statusFilter, loading]);

  useEffect(() => {
    if (loading) return;

    // Build waypoints in timeline order, mirroring the itinerary page:
    // airport -> (per day: flight, check out, activities, check in) -> airport.
    // OSRM keeps the waypoint order we pass, so this is the "best route
    // according to the timeline": the optimal drive between consecutive stops.
    interface WP {
      name: string;
      lat: number;
      lng: number;
      /** ISO date of the event behind this waypoint (null for the airport). */
      date: string | null;
    }
    const wps: WP[] = [];
    const push = (wp: WP) => {
      const last = wps[wps.length - 1];
      // Skip repeated consecutive locations (OSRM would snap them anyway).
      if (
        last &&
        Math.abs(last.lat - wp.lat) < 1e-5 &&
        Math.abs(last.lng - wp.lng) < 1e-5
      )
        return;
      wps.push(wp);
    };

    push({ ...AIRPORT, date: null });

    const events: { date: string | null; order: number; isAct: boolean; wp: WP }[] = [];
    for (const s of stays) {
      if (s.lat == null || s.lng == null) continue;
      if (!statusOk(s.plan_status)) continue;
      const base = { name: s.name, lat: s.lat, lng: s.lng, date: null as string | null };
      if (s.check_out)
        events.push({ date: s.check_out, order: 1, isAct: false, wp: { ...base, date: s.check_out } });
      if (s.check_in)
        events.push({ date: s.check_in, order: 3, isAct: false, wp: { ...base, date: s.check_in } });
    }
    for (const act of activities) {
      if (act.lat == null || act.lng == null) continue;
      if (!statusOk(act.plan_status)) continue;
      events.push({
        date: act.activity_date,
        order: 2,
        isAct: true,
        wp: { name: act.title, lat: act.lat, lng: act.lng, date: act.activity_date },
      });
    }
    for (const t of transports) {
      if (t.lat == null || t.lng == null) continue;
      if (!statusOk(t.plan_status)) continue;
      events.push({
        date: t.transport_date,
        order: 2,
        isAct: false,
        wp: { name: t.title, lat: t.lat, lng: t.lng, date: t.transport_date },
      });
    }
    events.sort((x, y) => {
      if (x.date === y.date) return x.order - y.order;
      if (!x.date) return 1;
      if (!y.date) return -1;
      return x.date.localeCompare(y.date);
    });

    // Same optimal-route ordering as the itinerary, so the drawn polyline
    // and the timeline never disagree about the day's sequence.
    let di = 0;
    while (di < events.length) {
      const date = events[di].date;
      if (!date) {
        di++;
        continue;
      }
      let dj = di;
      while (dj < events.length && events[dj].date === date) dj++;
      const actIdx: number[] = [];
      for (let k = di; k < dj; k++) if (events[k].order === 2 && events[k].isAct) actIdx.push(k);
      if (actIdx.length >= 2) {
        const slots = actIdx.map((k) => ({
          lat: events[k].wp.lat,
          lng: events[k].wp.lng,
          ev: events[k],
        }));
        const ordered = orderDayItems(slots, stays, date);
        actIdx.forEach((k, pos) => {
          events[k] = ordered[pos].ev;
        });
      }
      di = dj;
    }

    for (const ev of events) push(ev.wp);
    // Return to the airport at the end of the trip (undated waypoint).
    push({ ...AIRPORT, date: null });

    if (wps.length < 2) return; // nothing to route between

    const controller = new AbortController();
    // OSRM's free demo server is often slow or rate-limited; give up instead
    // of leaving "Calculating routes…" on screen forever.
    const timeout = setTimeout(() => controller.abort(), 20000);
    setRouting(true);

    const names = wps.map((p) => p.name);
    const coords = wps.map((p) => `${p.lng},${p.lat}`).join(";");

    fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson&annotations=distance,duration`,
      { signal: controller.signal }
    )
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data) => {
        const map = mapRef.current;
        if (!map || data.code !== "Ok" || !data.routes?.length) return;
        const route = data.routes[0];

        // OSRM doesn't return per-leg geometry, so slice the full route
        // polyline into one segment per leg using cumulative distance: each
        // leg's distance (which OSRM does return) says exactly where its
        // boundary falls along the route. The cut search only moves forward,
        // so cuts are strictly non-decreasing — slices can never overlap
        // (no duplicated stretches) and never degenerate into straight lines.
        const geom: [number, number][] = route.geometry.coordinates.map(
          ([lng, lat]: [number, number]) => [lat, lng] as [number, number]
        );
        const legsRaw: { distance: number; duration: number }[] = route.legs || [];

        // Cumulative distance along the geometry (haversine km), scaled so the
        // total matches OSRM's own route distance — absorbs the small metric
        // difference between haversine and OSRM's projected distances.
        const cum: number[] = [0];
        for (let k = 1; k < geom.length; k++)
          cum.push(cum[k - 1] + haversineKm(geom[k - 1], geom[k]));
        const geomTotal = cum[cum.length - 1] || 1;
        const osrmTotal =
          route.distance || legsRaw.reduce((s, l) => s + l.distance, 0) || 1;

        // Leg boundaries as distances from the route start: 0, leg0, leg0+leg1…
        const bounds: number[] = [0];
        for (const l of legsRaw) bounds.push(bounds[bounds.length - 1] + l.distance);

        // One cut index per waypoint (legs + 1 entries), monotonic by
        // construction: the search always continues from the previous cut.
        const cuts: number[] = [0];
        let search = 0;
        for (let b = 1; b < bounds.length; b++) {
          const target = (bounds[b] / osrmTotal) * geomTotal;
          let k = search;
          while (k < cum.length - 1 && cum[k] < target) k++;
          cuts.push(k);
          search = k;
        }

        const legInfos: LegInfo[] = legsRaw.map((leg, i) => {
          const a = cuts[i];
          const b = cuts[i + 1];
          const slice = b > a ? geom.slice(a, b + 1) : [];
          // Stub the slice with the actual waypoint coordinates so each
          // segment visibly touches the marker dots (OSRM snaps the route to
          // the road, which would otherwise leave a gap) and consecutive legs
          // share their endpoints exactly.
          const pts: [number, number][] = [];
          const add = (p: [number, number]) => {
            const last = pts[pts.length - 1];
            if (!last || last[0] !== p[0] || last[1] !== p[1]) pts.push(p);
          };
          if (wps[i]) add([wps[i].lat, wps[i].lng]);
          for (const p of slice) add(p);
          if (wps[i + 1]) add([wps[i + 1].lat, wps[i + 1].lng]);
          return {
            from: names[i],
            to: names[i + 1],
            km: leg.distance / 1000,
            minutes: leg.duration / 60,
            // The leg belongs to the day of its departing waypoint; if that
            // one is undated (e.g. the airport), use the destination's day.
            day: wps[i]?.date ?? wps[i + 1]?.date ?? null,
            coords: pts,
            // The stubbed waypoints are the line's first/last points, so the
            // navigation links target exactly the marker dots.
            start: pts[0],
            end: pts[pts.length - 1],
          };
        });
        setLegs(legInfos);
      })
      .catch(() => {
        /* OSRM demo server unavailable — keep markers only */
      })
      .finally(() => {
        clearTimeout(timeout);
        setRouting(false);
      });

    return () => {
      clearTimeout(timeout);
      controller.abort();
    };
  }, [loading, activities, transports, stays, statusOk]);

  /**
   * Draw one polyline per leg (blue), honouring the day filter: when a day
   * is selected only that day's segments stay on the map. Clicking a segment
   * on the map focuses it just like a row in the table below.
   */
  useEffect(() => {
    const map = mapRef.current;
    if (!map || loading) return;

    // Replace previous layers/highlight instead of stacking.
    legLayersRef.current.forEach((l) => l.remove());
    legLayersRef.current = [];
    legHighlightRef.current?.remove();
    legHighlightRef.current = null;
    if (legPopupRef.current) {
      legPopupRef.current.off();
      legPopupRef.current.remove();
      legPopupRef.current = null;
    }
    setActiveLeg(null);

    const visible = dayFilter ? legs.filter((l) => l.day === dayFilter) : legs;
    visible.forEach((leg) => {
      const i = legs.indexOf(leg);
      if (leg.coords.length < 2) return;
      const line = L.polyline(leg.coords, {
        color: "#2563eb",
        weight: 4,
        opacity: 0.8,
      });
      line.on("click", () => focusLeg(i));
      line.addTo(map);
      legLayersRef.current.push(line);
    });

    // When filtering to a single day, zoom to just that day's segments.
    if (dayFilter) {
      const pts = visible.flatMap((l) => l.coords);
      if (pts.length >= 2)
        map.fitBounds(L.latLngBounds(pts), { padding: [50, 50], maxZoom: 12 });
    }
    // focusLeg is stable enough here: it only closes over refs/state that are
    // re-created per render, and this effect re-runs whenever legs change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loading, legs, dayFilter]);

  /**
   * Click a leg (row or map segment): scroll the page to the map, zoom to
   * that segment and draw a pulsing green highlight over it, plus a popover
   * with the leg's data. Clicking the same leg again deselects it.
   */
  const focusLeg = (i: number) => {
    const map = mapRef.current;
    const leg = legs[i];
    if (!map || !leg || leg.coords.length < 2) return;

    const clearHighlight = () => {
      legHighlightRef.current?.remove();
      legHighlightRef.current = null;
      if (legPopupRef.current) {
        legPopupRef.current.off();
        legPopupRef.current.remove();
        legPopupRef.current = null;
      }
    };

    // Toggle off when the already-selected leg is clicked again.
    if (activeLeg === i) {
      setActiveLeg(null);
      clearHighlight();
      return;
    }
    setActiveLeg(i);
    mapEl.current?.scrollIntoView({ behavior: "smooth", block: "center" });

    clearHighlight();
    legHighlightRef.current = L.polyline(leg.coords, {
      // Emerald green — clearly distinct from the blue route line.
      color: "#10b981",
      weight: 8,
      opacity: 0.95,
      className: "leg-pulse",
    }).addTo(map);
    map.fitBounds(L.latLngBounds(leg.coords), { padding: [60, 60], maxZoom: 12 });

    // Info popover anchored at the segment's true visual middle. The middle
    // ARRAY index is wrong here: OSRM samples geometry unevenly (dense around
    // towns, sparse on long stretches), so the middle vertex can sit far from
    // the segment's centre — or on a stretch the route doubles back over.
    // Walk the cumulative distance instead and interpolate the exact point
    // at half the polyline's length.
    const legCum: number[] = [0];
    for (let k = 1; k < leg.coords.length; k++)
      legCum.push(legCum[k - 1] + haversineKm(leg.coords[k - 1], leg.coords[k]));
    const legTotal = legCum[legCum.length - 1];
    let mid: [number, number] = leg.coords[0];
    if (legTotal > 0) {
      const half = legTotal / 2;
      let k = 1;
      while (k < legCum.length - 1 && legCum[k] < half) k++;
      const segLen = legCum[k] - legCum[k - 1] || 1;
      const t = (half - legCum[k - 1]) / segLen;
      const a = leg.coords[k - 1];
      const b = leg.coords[k];
      mid = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    const di = leg.day ? days.indexOf(leg.day) : -1;
    const navHtml = navLinks(leg)
      .map(
        (n) =>
          `<a href="${n.url}" target="_blank" rel="noopener noreferrer" style="color:#2563eb;font-weight:600;text-decoration:none;white-space:nowrap">${n.label} ${faSvg("external", { size: 10, inline: true })}</a>`
      )
      .join('&emsp;·&emsp;');
    // offset [0, 0]: the popup's arrow tip sits exactly on the anchor point,
    // so it visibly touches the highlighted segment. (The old [0, 16] shifted
    // the whole popup — arrow included — leaving a gap whenever Leaflet
    // auto-flipped the popup below the anchor.)
    const popup = L.popup({ closeButton: true, offset: [0, 0], autoPanPadding: [40, 40] })
      .setLatLng(mid)
      .setContent(`
        <strong>${leg.from} → ${leg.to}</strong><br>
        ${di >= 0 ? `Day ${di + 1} · ${dayLabel(leg.day!)}<br>` : ""}
        ${leg.km.toFixed(0)} km · ${formatDuration(leg.minutes)} driving
        <div style="margin-top:6px;font-size:12px">Navigate: ${navHtml}</div>
      `)
      .addTo(map);
    // Manual close (✕) also clears the row selection + highlight.
    popup.on("popupclose", () => {
      legPopupRef.current = null;
      legHighlightRef.current?.remove();
      legHighlightRef.current = null;
      setActiveLeg(null);
    });
    legPopupRef.current = popup;
  };

  /* ---------- Split-screen sync: itinerary hover → map highlight ----------
     The map-focus bus publishes what the timeline is hovering:
       • "leg"  — pulse the matching OSRM polyline AND its start/end pins,
         frame the segment, and show a km/duration label on it.
       • "item" — pulse that activity/stay's pin and show its name in a
         label beside it.
     Decorations are tracked in refs so every hover change cleans up fully. */
  const mapFocus = useMapFocus();
  const hoverPinsRef = useRef<HTMLElement[]>([]);
  const hoverLabelRef = useRef<L.Tooltip | null>(null);
  const hoverEndpointLabelsRef = useRef<L.Tooltip[]>([]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !embedded) return;

    const clearHover = () => {
      for (const el of hoverPinsRef.current)
        el.classList.remove("trip-marker-pulse");
      hoverPinsRef.current = [];
      hoverLabelRef.current?.remove();
      hoverLabelRef.current = null;
      hoverEndpointLabelsRef.current.forEach((label) => label.remove());
      hoverEndpointLabelsRef.current = [];
    };

    if (!mapFocus) {
      clearHover();
      legHighlightRef.current?.remove();
      legHighlightRef.current = null;
      return;
    }

    /** Add the pulse class to the marker nearest these coordinates. */
    const pulseMarkerAt = (lat: number, lng: number) => {
      const entry = markerDaysRef.current.find(
        (m) => Math.abs(m.lat - lat) < 0.05 && Math.abs(m.lng - lng) < 0.05
      );
      const el = entry?.marker.getElement();
      if (el) {
        el.classList.add("trip-marker-pulse");
        hoverPinsRef.current.push(el);
      }
    };

    if (mapFocus.type === "item") {
      // Pulse the hovered item's pin + name label beside it.
      const entry =
        markerDaysRef.current.find(
          (m) => m.entity === mapFocus.entity && m.id === mapFocus.id
        ) ??
        markerDaysRef.current.find(
          (m) =>
            Math.abs(m.lat - mapFocus.lat) < 0.05 &&
            Math.abs(m.lng - mapFocus.lng) < 0.05
        );
      if (!entry) return;
      const el = entry.marker.getElement();
      if (el) {
        el.classList.add("trip-marker-pulse");
        hoverPinsRef.current.push(el);
      }
      hoverLabelRef.current = L.tooltip({
        permanent: true,
        direction: "right",
        offset: [14, 0],
        className: "trip-hover-label",
        interactive: false,
        opacity: 1,
      })
        .setLatLng([mapFocus.lat, mapFocus.lng])
        .setContent(mapFocus.label)
        .addTo(map);
      return clearHover;
    }

    // Leg hover: highlight the polyline, pulse both endpoint pins, and show
    // the distance/duration label at the segment's visual middle.
    const near = (a: [number, number], lat: number, lng: number) =>
      Math.abs(a[0] - lat) < 0.05 && Math.abs(a[1] - lng) < 0.05;
    const leg = legs.find(
      (l) =>
        l.coords.length >= 2 &&
        near(l.start, mapFocus.fromLat, mapFocus.fromLng) &&
        near(l.end, mapFocus.toLat, mapFocus.toLng)
    );
    if (!leg) return;
    legHighlightRef.current?.remove();
    legHighlightRef.current = L.polyline(leg.coords, {
      color: "#10b981",
      weight: 8,
      opacity: 0.95,
      className: "leg-pulse",
    }).addTo(map);
    map.flyToBounds(L.latLngBounds(leg.coords), {
      padding: [50, 50],
      maxZoom: 12,
      duration: 0.5,
    });
    pulseMarkerAt(leg.start[0], leg.start[1]);
    pulseMarkerAt(leg.end[0], leg.end[1]);
    hoverEndpointLabelsRef.current = [
      { point: leg.start, label: mapFocus.fromLabel },
      { point: leg.end, label: mapFocus.toLabel },
    ].map(({ point, label }) =>
      L.tooltip({ permanent: true, direction: "right", offset: [14, 0], className: "trip-hover-label", interactive: false, opacity: 1 })
        .setLatLng(point)
        .setContent(label)
        .addTo(map)
    );
    // Midpoint by cumulative distance (OSRM samples geometry unevenly, so
    // the middle ARRAY vertex can sit far from the segment's centre).
    const cum: number[] = [0];
    for (let k = 1; k < leg.coords.length; k++)
      cum.push(cum[k - 1] + haversineKm(leg.coords[k - 1], leg.coords[k]));
    const total = cum[cum.length - 1];
    let mid: [number, number] = leg.coords[0];
    if (total > 0) {
      const half = total / 2;
      let k = 1;
      while (k < cum.length - 1 && cum[k] < half) k++;
      const segLen = cum[k] - cum[k - 1] || 1;
      const t = (half - cum[k - 1]) / segLen;
      const a = leg.coords[k - 1];
      const b = leg.coords[k];
      mid = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    hoverLabelRef.current = L.tooltip({
      permanent: true,
      direction: "center",
      className: "trip-hover-label",
      interactive: false,
      opacity: 1,
    })
      .setLatLng(mid)
      .setContent(`${leg.km.toFixed(0)} km · ~${formatDuration(leg.minutes)}`)
      .addTo(map);
    return () => {
      clearHover();
      legHighlightRef.current?.remove();
      legHighlightRef.current = null;
    };
  }, [mapFocus, embedded, legs]);

  /** One day's legs list — shared by the mobile accordion and the desktop
   *  day tabs. `bordered` adds the hairline that separates it from the day
   *  header in the accordion layout. */
  const renderDayLegs = (groupLegs: LegInfo[], bordered: boolean) => (
    <ul
      className={`flex min-h-0 flex-col gap-1.5 overflow-hidden p-2 ${
        bordered ? "border-t border-foreground/8" : ""
      }`}
    >
      {groupLegs.map((leg) => {
        const i = legs.indexOf(leg);
        return (
          <li
            key={i}
            className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-1.5"
          >
            <button
              type="button"
              onClick={() => focusLeg(i)}
              aria-pressed={activeLeg === i}
              className={`flex min-w-0 flex-1 cursor-pointer flex-col gap-1 rounded-xl px-3 py-2.5 text-left transition-colors sm:flex-row sm:items-center sm:justify-between sm:gap-3 ${
                activeLeg === i
                  ? "bg-emerald-500/15 ring-1 ring-emerald-500/50"
                  : "bg-foreground/[0.04] hover:bg-foreground/[0.08] dark:bg-foreground/[0.07]"
              }`}
            >
              {/* On phones the stop names wrap over as many lines as they
                  need — no truncation, so the full text is readable; km/time
                  sit on their own line below. */}
              <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-sm leading-snug text-foreground">
                <span className="break-words">{leg.from}</span>
                <span aria-hidden className="shrink-0 text-accent">
                  →
                </span>
                <span className="break-words">{leg.to}</span>
              </span>
              <span className="flex items-center gap-3 text-sm sm:shrink-0">
                <span className="font-medium text-foreground">
                  {leg.km.toFixed(0)} km
                </span>
                <span className="text-muted">
                  {formatDuration(leg.minutes)}
                </span>
              </span>
            </button>
            <span
              className="flex shrink-0 items-center gap-1 self-end sm:self-auto"
              role="group"
              aria-label={`Navigate ${leg.from} to ${leg.to}`}
            >
              {navLinks(leg).map((n) => (
                <a
                  key={n.key}
                  href={n.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={`Open this leg in ${n.label}`}
                  aria-label={`Open this leg in ${n.label}`}
                  className="flex size-7 cursor-pointer items-center justify-center rounded-lg bg-foreground/[0.06] text-xs font-bold text-muted transition-colors hover:bg-foreground/[0.14] hover:text-foreground"
                >
                  {n.label[0]}
                </a>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );

  if (loading)
    return (
      /* Page skeleton mirroring the real layout: hero (label, title, legend
         chips, blurb), day-filter chip row, the 60vh map card, the four
         driving-stat cards, then the route card. */
      <div className="flex flex-col gap-6">
        <div className="flex flex-col gap-3">
          <Skeleton className="h-3.5 w-32" />
          <Skeleton className="h-11 w-2/3 max-w-md rounded-xl sm:h-14" />
          <div className="flex flex-wrap gap-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-7 w-24 rounded-full" />
            ))}
          </div>
          <div className="flex max-w-xl flex-col gap-1.5">
            <Skeleton className="h-3.5 w-full" />
            <Skeleton className="h-3.5 w-3/4" />
          </div>
        </div>

        {/* Day filter chips */}
        <div className="flex gap-1.5 overflow-hidden">
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="h-9 w-32 rounded-full" />
          <Skeleton className="hidden h-9 w-32 rounded-full sm:block" />
        </div>

        {/* Map card — matches the real h-[60vh] min-h-[380px] container */}
        <Skeleton className="h-[60vh] min-h-[380px] w-full rounded-2xl" />

        {/* Driving stats: four stat cards, same grid as the real thing */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-[5.25rem] rounded-3xl" />
          ))}
        </div>

        {/* Route-by-day card */}
        <div className="flex flex-col gap-3 rounded-2xl bg-surface p-4 shadow-surface">
          <Skeleton className="h-5 w-64 rounded-md" />
          <Skeleton className="h-3.5 w-full max-w-lg" />
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-12 w-full rounded-2xl" />
          ))}
        </div>
      </div>
    );

  const chipCls = (active: boolean) =>
    `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-sm whitespace-nowrap transition-all ${
      active
        ? "bg-accent text-accent-foreground shadow-md shadow-accent/25"
        : "bg-foreground/[0.05] hover:bg-foreground/[0.1] dark:bg-foreground/[0.08] dark:hover:bg-foreground/[0.14]"
    }`;

  // Overall driving stats for the cards between the map and the accordions
  // (they follow the day filter, like the old "Day total" row did).
  const totalKm = visibleLegs.reduce((s, l) => s + l.km, 0);
  const totalMin = visibleLegs.reduce((s, l) => s + l.minutes, 0);

  /* ---------- Embedded (split-screen itinerary pane) render ----------
     Edge-to-edge map + place search + a compact glass route-summary HUD;
     everything else (hero, filters, stat cards, leg accordions) belongs to
     the full map page. */
  if (embedded) {
    return (
      <div className="relative h-full w-full overflow-hidden">
        <div ref={mapEl} className="h-full w-full" />
        <div className="absolute left-3 right-3 top-3 z-[1000] sm:right-auto sm:w-72">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (hits.length) chooseHit(hits[0]);
            }}
            className="flex items-center gap-2 rounded-2xl border border-foreground/15 bg-background/95 px-3 py-2 shadow-lg backdrop-blur"
          >
            <Icon name="compass" className="shrink-0 text-muted" />
            <input
              value={searchQ}
              onChange={(e) => {
                setSearchQ(e.target.value);
                setSearchOpen(true);
              }}
              onFocus={() => setSearchOpen(true)}
              placeholder="Search a place…"
              aria-label="Search places on the map"
              className="w-full bg-transparent text-sm outline-none placeholder:text-muted"
            />
            {searchQ && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQ("");
                  setHits([]);
                  setSearchOpen(false);
                }}
                className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[11px] text-muted hover:bg-foreground/20"
              >
                ×
              </button>
            )}
          </form>
          {searchOpen && (searching || hits.length > 0 || searchQ.trim().length >= 3) && (
            <div className="mt-2 overflow-hidden rounded-2xl border border-foreground/15 bg-background/95 shadow-lg">
              {searching && !hits.length && (
                <div className="px-3 py-2 text-xs text-muted">Searching…</div>
              )}
              {!searching && !hits.length && (
                <div className="px-3 py-2 text-xs text-muted">No places found</div>
              )}
              {hits.map((h, i) => (
                <button
                  key={`${h.lat},${h.lng},${i}`}
                  type="button"
                  onClick={() => chooseHit(h)}
                  className="block w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-foreground/8"
                >
                  <span className="block truncate text-sm font-medium">{h.name}</span>
                  <span className="block truncate text-xs text-muted">{h.detail}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        {/* Glass route summary — total driving for the current filter. */}
        {legs.length > 0 && (
          <div className="glass absolute bottom-3 left-3 right-3 z-[1000] flex items-center gap-2 rounded-2xl px-3 py-2 text-xs sm:right-auto">
            <Icon name="route" className="shrink-0" />
            <span className="tabular-nums">
              {Math.round(totalKm).toLocaleString("en-GB")} km
            </span>
            <span aria-hidden className="opacity-40">•</span>
            <span className="tabular-nums">{formatDuration(totalMin)}</span>
            <span aria-hidden className="opacity-40">•</span>
            <span className="tabular-nums">
              {visibleLegs.length} {visibleLegs.length === 1 ? "leg" : "legs"}
            </span>
            {dayFilter && (
              <>
                <span aria-hidden className="opacity-40">•</span>
                <button
                  type="button"
                  onClick={() => setDayFilter(null)}
                  className="cursor-pointer font-semibold text-accent"
                >
                  Day {days.indexOf(dayFilter) + 1} — show all
                </button>
              </>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* ---------- Hero (mirrors the itinerary page) ---------- */}
      <Reveal>
        <div className="flex flex-col gap-3">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-accent">
            {trip ? tripDateLabel(trip) : "Driving route"}
          </p>
          <h1 className="font-display text-4xl font-bold leading-tight sm:text-5xl">
            Trip <span className="text-gradient">Map</span>
          </h1>
          <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
            <span className="glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1">
              <Icon name="plane" /> Airport
            </span>
            <span className="glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1">
              <Icon name="bed" /> Stay
            </span>
            <span className="glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1">
              <Icon name="star" /> Activity
            </span>
            <span className="glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1">
              <Icon name="car" /> Transport
            </span>
            {routing && (
              <span className="glass inline-flex items-center gap-1.5 rounded-lg px-3 py-1">
                Calculating routes…
              </span>
            )}
          </div>
          <p className="max-w-xl text-sm text-muted">
            Every stop of the itinerary on one map, with the best driving route
            between them (OSRM). Pick a day, then tap a segment or a row to
            highlight it on the map.
            {editable &&
              " Search a place or click any point — the popup lists the top 5 nearby places (within 200 m), and any of them can become an activity via the assistant."}
          </p>
        </div>
      </Reveal>

      {/* Day filter: "All days" or a single day — only that day's driving
          segments are drawn on the map and listed below. On mobile it is a
          single scrollable line with edge fades; on desktop it wraps. */}
      {days.length > 0 && (
        <div className="relative -mx-4 sm:mx-0">
          <div
            ref={dayFilterRef}
            role="group"
            aria-label="Filter route by day"
            onScroll={updateDayFades}
            className="no-scrollbar flex items-center gap-1.5 overflow-x-auto px-4 sm:flex-wrap sm:overflow-visible sm:px-0"
          >
            <button
              type="button"
              onClick={() => setDayFilter(null)}
              aria-pressed={dayFilter === null}
              className={chipCls(dayFilter === null)}
            >
              All days
            </button>
            {days.map((d, i) => (
              <button
                key={d}
                type="button"
                onClick={() => setDayFilter(dayFilter === d ? null : d)}
                aria-pressed={dayFilter === d}
                className={chipCls(dayFilter === d)}
              >
                <span className="font-semibold">Day {i + 1}</span>
                <span className="text-xs opacity-75">· {dayLabel(d)}</span>
              </button>
            ))}
          </div>
          <div
            aria-hidden
            className={`scroll-fade-left sm:hidden ${dayFadeL ? "opacity-100" : "opacity-0"}`}
          />
          <div
            aria-hidden
            className={`scroll-fade-right sm:hidden ${dayFadeR ? "opacity-100" : "opacity-0"}`}
          />
        </div>
      )}

      {/* Status filter — global store, same selection as itinerary & costs. */}
      <StatusFilterChips className="-mt-3" />

      <Reveal>
        <Card className="overflow-visible p-0">
          <div className="relative">
            <div ref={mapEl} className="h-[60vh] min-h-[380px] w-full overflow-hidden rounded-2xl" />
            {/* Place search (Nominatim/OSM) — picking a result flies there and
                offers "Add activity here" for trip editors. */}
            <div className="absolute left-3 right-3 top-3 z-[1000] sm:right-auto sm:w-80">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (hits.length) chooseHit(hits[0]);
                }}
                className="flex items-center gap-2 rounded-2xl border border-foreground/15 bg-background/95 px-3 py-2 shadow-lg backdrop-blur"
              >
                <Icon name="compass" className="shrink-0 text-muted" />
                <input
                  value={searchQ}
                  onChange={(e) => {
                    setSearchQ(e.target.value);
                    setSearchOpen(true);
                  }}
                  onFocus={() => setSearchOpen(true)}
                  placeholder="Search a place…"
                  aria-label="Search places on the map"
                  className="w-full bg-transparent text-sm outline-none placeholder:text-muted"
                />
                {searchQ && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => {
                      setSearchQ("");
                      setHits([]);
                      setSearchOpen(false);
                    }}
                    className="flex size-5 shrink-0 items-center justify-center rounded-full bg-foreground/10 text-[11px] text-muted hover:bg-foreground/20"
                  >
                    ×
                  </button>
                )}
              </form>
              {searchOpen && (searching || hits.length > 0 || searchQ.trim().length >= 3) && (
                <div className="mt-2 overflow-hidden rounded-2xl border border-foreground/15 bg-background/95 shadow-lg">
                  {searching && !hits.length && (
                    <div className="px-3 py-2 text-xs text-muted">Searching…</div>
                  )}
                  {!searching && !hits.length && (
                    <div className="px-3 py-2 text-xs text-muted">No places found</div>
                  )}
                  {hits.map((h, i) => (
                    <button
                      key={`${h.lat},${h.lng},${i}`}
                      type="button"
                      onClick={() => chooseHit(h)}
                      className="block w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-foreground/8"
                    >
                      <span className="block truncate text-sm font-medium">{h.name}</span>
                      <span className="block truncate text-xs text-muted">{h.detail}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </Card>
      </Reveal>
      {editable && (
        <p className="text-xs text-muted">
          Tip: click any point on the map — or search a place — to see the top
          5 nearby spots (within 200 m) and add one as an activity with the
          assistant (photos and details go in the chat).
        </p>
      )}

      {/* ---------- Overall driving stats (map ↔ accordions) ---------- */}
      {legs.length > 0 && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
          {(
            [
              {
                icon: "route",
                value: `${totalKm.toFixed(0)} km`,
                label: dayFilter ? "Day distance" : "Total distance",
              },
              {
                icon: "stopwatch",
                value: formatDuration(totalMin),
                label: dayFilter ? "Day driving" : "Total driving",
              },
              {
                icon: "signsPost",
                value: String(visibleLegs.length),
                label: dayFilter ? "Legs this day" : "Legs",
              },
              {
                icon: "calendar",
                value: String(legGroups.length),
                label: dayFilter ? "Day" : "Days covered",
              },
            ] as const
          ).map((s, i) => (
            <Reveal key={s.label} delay={i * 70}>
              <div className="stat-card group flex items-center gap-3 rounded-3xl p-4 sm:gap-3.5 sm:p-5">
                <span className="relative flex size-10 shrink-0 items-center justify-center rounded-2xl bg-accent/12 text-lg ring-1 ring-inset ring-accent/15 transition-transform duration-300 group-hover:-rotate-3 group-hover:scale-110 sm:size-12 sm:text-xl">
                  <Icon name={s.icon} />
                </span>
                <span className="relative flex flex-col leading-tight">
                  <span className="font-display text-xl font-bold tracking-tight sm:text-2xl">
                    {s.value}
                  </span>
                  <span className="mt-0.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted">
                    {s.label}
                  </span>
                </span>
              </div>
            </Reveal>
          ))}
        </div>
      )}

      {legs.length > 0 && (
        <Reveal>
        <Card className="p-4">
          <h2 className="mb-2 text-lg font-semibold">
            Driving route — grouped by day (OSRM)
          </h2>
          <p className="mb-2 text-xs text-muted">
            Waypoints follow the itinerary day by day: airport → check-outs →
            activities → check-ins → airport.
          </p>
          <p className="mb-2 text-xs text-muted">
            {isDesktop
              ? "Pick a day tab to list its legs — tap a leg to highlight it on the map (green); the G / A / W buttons open it in Google Maps, Apple Maps or Waze."
              : "Tap a leg to highlight it on the map (green) and see its details — the G / A / W buttons open it for navigation in Google Maps, Apple Maps or Waze. Only one day is expanded at a time."}
            {dayFilter && " Showing only the selected day — pick “All days” to see the full route."}
          </p>
          {isDesktop ? (
            <SharedElementTransition>
            <Tabs
              selectedKey={openDay ?? legGroups[0]?.[0] ?? "undated"}
              onSelectionChange={(key) =>
                setOpenDay(String(key) === "undated" ? null : String(key))
              }
            >
              <Tabs.ListContainer className="overflow-x-auto">
                <Tabs.List>
                  {legGroups.map(([day, groupLegs]) => {
                    const id = day ?? "undated";
                    // The selected day tab gets a rounded capsule derived
                    // from the primary (accent) colour.
                    const selected =
                      id === (openDay ?? legGroups[0]?.[0] ?? "undated");
                    return (
                      <Tabs.Tab
                        key={id}
                        id={id}
                        className="whitespace-nowrap"
                        style={
                          selected
                            ? {
                                backgroundColor:
                                  "color-mix(in oklab, var(--accent) 16%, transparent)",
                                color: "var(--accent)",
                                borderRadius: "0.75rem",
                                boxShadow:
                                  "inset 0 0 0 1px color-mix(in oklab, var(--accent) 35%, transparent)",
                              }
                            : undefined
                        }
                      >
                        {day ? (
                          <>
                            Day {days.indexOf(day) + 1}
                            <span
                              className={
                                selected ? "font-normal opacity-75" : "font-normal text-muted"
                              }
                            >
                              {" "}
                              · {dayLabel(day)}
                            </span>
                          </>
                        ) : (
                          "Undated stops"
                        )}
                        <span
                          className={`ml-2 rounded-sm px-2 py-0.5 text-xs ${
                            selected ? "opacity-80" : "bg-foreground/8 text-muted"
                          }`}
                          style={
                            selected
                              ? { backgroundColor: "color-mix(in oklab, var(--accent) 14%, transparent)" }
                              : undefined
                          }
                        >
                          {groupLegs.length}
                        </span>
                      </Tabs.Tab>
                    );
                  })}
                  <Tabs.Indicator />
                </Tabs.List>
              </Tabs.ListContainer>
              {legGroups.map(([day, groupLegs]) => (
                <Tabs.Panel
                  key={day ?? "undated"}
                  id={day ?? "undated"}
                  className="mt-3"
                >
                  <div className="tl-card overflow-hidden rounded-2xl">
                    {renderDayLegs(groupLegs, false)}
                  </div>
                </Tabs.Panel>
              ))}
            </Tabs>
            </SharedElementTransition>
          ) : (
          <ul aria-label="Route legs by day" className="flex flex-col gap-2">
            {legGroups.map(([day, groupLegs]) => {
              const open = openDay === day;
              const totalKm = groupLegs.reduce((s, l) => s + l.km, 0);
              const totalMin = groupLegs.reduce((s, l) => s + l.minutes, 0);
              return (
                <li
                  key={day ?? "undated"}
                  // `.tl-card` (globals.css): the same shadow-first surface
                  // as the itinerary timeline cards — hairline inner highlight
                  // and ambient shadows at rest, lift + accent halo + sheen
                  // sweep on hover. No hard border.
                  className="tl-card group overflow-hidden rounded-2xl"
                >
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenDay(open ? null : day)}
                    className="flex w-full cursor-pointer items-center justify-between gap-3 px-3.5 py-3 text-left"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      {/* Chevron in the itinerary's style: a circle that
                          rotates and turns accent-coloured when open. An
                          inline SVG instead of the ▾ glyph — the glyph's
                          font metrics sit off-axis in the circle, which made
                          the row look vertically misaligned. */}
                      <span
                        aria-hidden
                        className={`flex size-7 shrink-0 items-center justify-center rounded-full transition-all duration-300 ${
                          open
                            ? "rotate-180 bg-accent/12 text-accent"
                            : "text-muted group-hover:bg-foreground/8"
                        }`}
                      >
                        <svg
                          width="12"
                          height="12"
                          viewBox="0 0 24 24"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="m6 9 6 6 6-6" />
                        </svg>
                      </span>
                      <span className="truncate text-sm font-semibold text-foreground">
                        {day ? (
                          <>
                            Day {days.indexOf(day) + 1}
                            <span className="font-normal text-muted">
                              {" "}
                              · {dayLabel(day)}
                            </span>
                          </>
                        ) : (
                          "Undated stops"
                        )}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2.5 text-xs text-muted">
                      <span>
                        {groupLegs.length} leg{groupLegs.length === 1 ? "" : "s"}
                      </span>
                      <span className="font-semibold text-foreground">
                        {totalKm.toFixed(0)} km
                      </span>
                      <span>{formatDuration(totalMin)}</span>
                    </span>
                  </button>
                  {/* Same collapse animation as the itinerary timeline:
                      grid rows 0fr→1fr eases the height; CSS handles the
                      visibility flip so collapsed legs stay out of the
                      accessibility tree and tab order. */}
                  <div className={`acc-panel${open ? " open" : ""}`}>
                    {renderDayLegs(groupLegs, true)}
                    </div>
                </li>
              );
            })}
          </ul>
          )}
          <p className="mt-2 text-xs text-muted">
            Map data © OpenStreetMap contributors · routing by OSRM (free).{" "}
            <a
              href="https://www.openstreetmap.org/copyright"
              target="_blank"
              rel="noopener noreferrer"
              className="text-accent underline"
            >
              License
            </a>
          </p>
        </Card>
        </Reveal>
      )}
    </div>
  );
}

/** Draft items get a gray ring so the status is visible at a glance. */
const markerClass = (status?: string | null) =>
  `trip-marker${status === "draft" ? " trip-marker-draft" : ""}`;

/** Status select embedded in a marker popup (editors only). */
const statusSelectHtml = (
  entity: string,
  id: number,
  status: string | null | undefined,
  editable: boolean
) =>
  editable
    ? `<div style="margin-top:6px"><select data-plan-status="${entity}:${id}" aria-label="Item status" style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;border-radius:9999px;padding:2px 18px 2px 8px;border:1px solid rgba(0,0,0,.18);cursor:pointer;background:#fff;color:${
        status === "draft" ? "#475569" : "#047857"
      }">
        <option value="draft"${status === "draft" ? " selected" : ""}>Draft</option>
        <option value="confirmed"${status !== "draft" ? " selected" : ""}>Confirmed</option>
      </select></div>`
    : "";

/** Escape a string for safe interpolation into Leaflet popup HTML. */
function escapeHtml(s: string): string {
  return s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** A Nominatim search hit for the map search box. */
interface PlaceHit {
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

function formatDuration(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = Math.round(minutes % 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}
