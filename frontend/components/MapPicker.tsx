"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Input, Label, Spinner, TextField } from "@heroui/react";
import { faSvg } from "./Icon";

export interface LatLng {
  lat: number;
  lng: number;
}

interface MapPickerProps {
  value: LatLng | null;
  onChange: (point: LatLng | null) => void;
  /** Default center when no point is set yet. */
  center?: [number, number];
  zoom?: number;
  height?: number;
  label?: string;
}

// Nominatim requires a descriptive identifier; the browser sends Origin/Referer
// automatically, which satisfies their usage policy for light interactive use.
const NOMINATIM = "https://nominatim.openstreetmap.org/search";

export default function MapPicker({
  value,
  onChange,
  center = [56.5, -4.5], // Scotland by default
  zoom = 7,
  height = 320,
  label = "Location",
}: MapPickerProps) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const pinIcon = L.divIcon({
    className: "",
    html: `<div class="trip-marker" style="background:#0B57D0">${faSvg("pin", {
      size: 14,
    })}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

  // Init map once.
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    const start: L.LatLngExpression = value ? [value.lat, value.lng] : center;
    const map = L.map(mapEl.current).setView(start, value ? 12 : zoom);
    mapRef.current = map;

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    }).addTo(map);

    // Click anywhere to drop/move the pin.
    map.on("click", (e: L.LeafletMouseEvent) => {
      setPoint({ lat: e.latlng.lat, lng: e.latlng.lng }, false);
    });

    // The map lives inside a modal that animates in; Leaflet can measure the
    // container before layout settles. Re-measure shortly after mount.
    const t = setTimeout(() => map.invalidateSize(), 200);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the marker + map centered in sync with the incoming value.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (!value) {
      markerRef.current?.remove();
      markerRef.current = null;
      return;
    }

    const latlng: L.LatLngExpression = [value.lat, value.lng];
    if (markerRef.current) {
      markerRef.current.setLatLng(latlng);
    } else {
      markerRef.current = L.marker(latlng, {
        icon: pinIcon,
        draggable: true,
      }).addTo(map);
      markerRef.current.on("dragend", () => {
        const p = markerRef.current!.getLatLng();
        setPoint({ lat: p.lat, lng: p.lng }, false);
      });
    }
    // Don't recenter the map on every external change to avoid fighting the
    // user's panning; only pan when we don't have a marker positioned yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng]);

  const setPoint = (point: LatLng, recenter = true) => {
    onChange(point);
    if (recenter && mapRef.current) {
      mapRef.current.setView([point.lat, point.lng], Math.max(mapRef.current.getZoom(), 12));
    }
  };

  const runSearch = async () => {
    const q = query.trim();
    if (!q) return;
    setSearching(true);
    setSearchError(null);
    setResults([]);
    try {
      const url = `${NOMINATIM}?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`;
      const res = await fetch(url, { headers: { Accept: "application/json" } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data: NominatimResult[] = await res.json();
      setResults(data);
      if (data.length === 0) setSearchError("No matches found.");
    } catch {
      setSearchError("Search failed — try again.");
    } finally {
      setSearching(false);
    }
  };

  const pickResult = (r: NominatimResult) => {
    const point = { lat: parseFloat(r.lat), lng: parseFloat(r.lon) };
    setPoint(point, true);
    setResults([]);
    setQuery(r.display_name.split(",")[0]);
  };

  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>

      <div className="flex gap-2">
        <TextField
          value={query}
          onChange={(v) => setQuery(String(v ?? ""))}
        >
          <Input
            placeholder="Search a place (e.g. Fort William)…"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                runSearch();
              }
            }}
          />
        </TextField>
        <button
          type="button"
          onClick={runSearch}
          disabled={searching}
          className="shrink-0 rounded-lg bg-accent px-3 py-2 text-sm font-medium text-white disabled:opacity-50"
        >
          {searching ? <Spinner size="sm" /> : "Search"}
        </button>
      </div>

      {searchError && <p className="text-xs text-danger">{searchError}</p>}

      {results.length > 0 && (
        <ul className="max-h-44 overflow-auto rounded-lg border border-default-200 bg-content1 text-sm">
          {results.map((r, i) => (
            <li key={i}>
              <button
                type="button"
                onClick={() => pickResult(r)}
                className="block w-full px-3 py-2 text-left hover:bg-default-100"
              >
                {r.display_name}
              </button>
            </li>
          ))}
        </ul>
      )}

      <div
        ref={mapEl}
        className="w-full overflow-hidden rounded-lg"
        style={{ height }}
      />

      <div className="flex items-center justify-between text-xs text-muted">
        <span>
          {value
            ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`
            : "Click the map or search to drop a pin."}
        </span>
        {value && (
          <button
            type="button"
            onClick={() => onChange(null)}
            className="text-danger hover:underline"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
}