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
  /**
   * The position as saved in the database when the editor opened. Drawn as
   * a muted pin and one click away via "Revert to saved" — clicking the map
   * never destroys it, so an accidental tap can't lose the original spot.
   */
  initialValue?: LatLng | null;
  /** Default center when no point is set yet. */
  center?: [number, number];
  zoom?: number;
  height?: number;
  label?: string;
}

// Nominatim requires a descriptive identifier; the browser sends Origin/Referer
// automatically, which satisfies their usage policy for light interactive use.
const NOMINATIM = "https://nominatim.openstreetmap.org/search";

const markerIcon = (bg: string) =>
  L.divIcon({
    className: "",
    html: `<div class="trip-marker" style="background:${bg}">${faSvg("pin", {
      size: 14,
    })}</div>`,
    iconSize: [30, 30],
    iconAnchor: [15, 15],
  });

export default function MapPicker({
  value,
  onChange,
  initialValue = null,
  center = [56.5, -4.5], // Scotland by default
  zoom = 7,
  height = 320,
  label = "Location",
}: MapPickerProps) {
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const pendingRef = useRef<L.Marker | null>(null);
  const savedRef = useRef<L.Marker | null>(null);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<NominatimResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  // A candidate position from a map click / marker drag — NOT committed
  // until the user confirms. The saved value stays untouched meanwhile.
  const [pending, setPending] = useState<LatLng | null>(null);

  const pinIcon = markerIcon("#0F766E");
  const pendingIcon = markerIcon("#B45309");
  const savedIcon = markerIcon("#6B7280");

  const samePoint = (a: LatLng | null, b: LatLng | null) =>
    !!a && !!b && Math.abs(a.lat - b.lat) < 1e-9 && Math.abs(a.lng - b.lng) < 1e-9;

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

    // Clicking the map proposes a position — the user confirms it below the
    // map. An accidental tap can never overwrite the saved spot.
    map.on("click", (e: L.LeafletMouseEvent) => {
      setPending({ lat: e.latlng.lat, lng: e.latlng.lng });
    });

    // The map lives inside a modal that animates in; Leaflet can measure the
    // container before layout settles. Re-measure shortly after mount.
    const t = setTimeout(() => map.invalidateSize(), 200);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
      pendingRef.current = null;
      savedRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the committed marker in sync with the incoming value. Dragging the
  // marker proposes a position too: the pin snaps back and the candidate
  // appears as the amber pending marker until confirmed.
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
        // Snap the committed pin back; the drop point becomes the pending
        // candidate (amber marker + confirm bar).
        markerRef.current!.setLatLng([value.lat, value.lng]);
        setPending({ lat: p.lat, lng: p.lng });
      });
    }
    // Don't recenter the map on every external change to avoid fighting the
    // user's panning; only pan when we don't have a marker positioned yet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value?.lat, value?.lng]);

  // The pending (unconfirmed) candidate marker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (!pending) {
      pendingRef.current?.remove();
      pendingRef.current = null;
      return;
    }
    const latlng: L.LatLngExpression = [pending.lat, pending.lng];
    if (pendingRef.current) pendingRef.current.setLatLng(latlng);
    else pendingRef.current = L.marker(latlng, { icon: pendingIcon }).addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending?.lat, pending?.lng]);

  // The muted "saved position" marker — shown whenever the current value has
  // drifted from the database position, so reverting is always one click.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const show =
      initialValue != null && !samePoint(initialValue, value) && !samePoint(initialValue, pending);
    if (!show) {
      savedRef.current?.remove();
      savedRef.current = null;
      return;
    }
    const latlng: L.LatLngExpression = [initialValue!.lat, initialValue!.lng];
    if (savedRef.current) savedRef.current.setLatLng(latlng);
    else
      savedRef.current = L.marker(latlng, {
        icon: savedIcon,
        zIndexOffset: -500,
        opacity: 0.75,
      }).addTo(map);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialValue?.lat, initialValue?.lng, value?.lat, value?.lng, pending?.lat, pending?.lng]);

  const commit = (point: LatLng, recenter: boolean) => {
    onChange(point);
    setPending(null);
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
    // An explicit list pick is a deliberate choice — commit it right away.
    commit({ lat: parseFloat(r.lat), lng: parseFloat(r.lon) }, true);
    setResults([]);
    setQuery(r.display_name.split(",")[0]);
  };

  const drifted =
    initialValue != null && value != null && !samePoint(initialValue, value);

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

      {/* Confirm bar for a proposed (click/drag) position. */}
      {pending && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
          <span className="text-foreground/80">
            Move the pin to{" "}
            <span className="font-medium tabular-nums">
              {pending.lat.toFixed(5)}, {pending.lng.toFixed(5)}
            </span>
            ?
          </span>
          <span className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => commit(pending, false)}
              className="rounded-md bg-amber-600 px-2.5 py-1 font-medium text-white transition hover:bg-amber-700"
            >
              Move pin
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="rounded-md border border-foreground/15 px-2.5 py-1 transition hover:bg-foreground/5"
            >
              Keep current
            </button>
          </span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <span>
          {value
            ? `${value.lat.toFixed(5)}, ${value.lng.toFixed(5)}`
            : "Click the map or search to drop a pin."}
        </span>
        <span className="flex items-center gap-3">
          {drifted && (
            <button
              type="button"
              onClick={() => {
                onChange(initialValue);
                setPending(null);
              }}
              className="text-accent hover:underline"
            >
              Revert to saved
            </button>
          )}
          {value && (
            <button
              type="button"
              onClick={() => {
                onChange(null);
                setPending(null);
              }}
              className="text-danger hover:underline"
            >
              Clear
            </button>
          )}
        </span>
      </div>
    </div>
  );
}

interface NominatimResult {
  display_name: string;
  lat: string;
  lon: string;
}