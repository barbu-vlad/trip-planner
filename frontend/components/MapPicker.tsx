"use client";

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Label } from "@heroui/react";
import { Icon, faSvg } from "./Icon";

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

/** One geocoded place — same shape the map view's search uses. */
interface PlaceHit {
  name: string;
  detail: string;
  lat: number;
  lng: number;
}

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

  /* ---------- Place search — same pattern as the map view ---------- */
  const [searchQ, setSearchQ] = useState("");
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  /** Guards against out-of-order debounced Nominatim responses. */
  const searchSeqRef = useRef(0);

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

  /* ---------- Debounced geocoding (same as the map view) ---------- */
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
          `${NOMINATIM}?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`,
          { headers: { "Accept-Language": "en,ro" } }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data: unknown[] = await res.json();
        if (seq !== searchSeqRef.current) return; // a newer query won
        setHits(
          (data as Record<string, unknown>[])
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

  const commit = (point: LatLng) => {
    onChange(point);
    setPending(null);
  };

  /** Search result picked: an explicit choice — commit it and fly there. */
  const chooseHit = (h: PlaceHit) => {
    commit({ lat: h.lat, lng: h.lng });
    setSearchOpen(false);
    setHits([]);
    setSearchQ(h.name);
    const map = mapRef.current;
    if (map) map.flyTo([h.lat, h.lng], Math.max(map.getZoom(), 14), { duration: 0.8 });
  };

  const drifted =
    initialValue != null && value != null && !samePoint(initialValue, value);

  return (
    <div className="flex flex-col gap-2">
      <Label>{label}</Label>

      {/* Search field + results dropdown — mirrors the map view's search. */}
      <div className="relative">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (hits.length) chooseHit(hits[0]);
          }}
          className="flex items-center gap-2 rounded-2xl border border-foreground/15 bg-background px-3 py-2 shadow-sm focus-within:border-accent/50"
        >
          <Icon name="compass" className="shrink-0 text-muted" />
          <input
            value={searchQ}
            onChange={(e) => {
              setSearchQ(e.target.value);
              setSearchOpen(true);
            }}
            onFocus={() => setSearchOpen(true)}
            placeholder="Search a place (e.g. Fort William)…"
            aria-label="Search places"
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
              className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full bg-foreground/10 text-[11px] text-muted hover:bg-foreground/20"
            >
              ×
            </button>
          )}
        </form>
        {searchOpen && (searching || hits.length > 0 || searchQ.trim().length >= 3) && (
          <div className="absolute left-0 right-0 top-full z-20 mt-2 overflow-hidden rounded-2xl border border-foreground/15 bg-background shadow-lg">
            {searching && !hits.length && (
              <div className="px-3 py-2 text-xs text-muted">Searching…</div>
            )}
            {!searching && !hits.length && searchQ.trim().length >= 3 && (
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
              onClick={() => commit(pending)}
              className="cursor-pointer rounded-md bg-amber-600 px-2.5 py-1 font-medium text-white transition hover:bg-amber-700"
            >
              Move pin
            </button>
            <button
              type="button"
              onClick={() => setPending(null)}
              className="cursor-pointer rounded-md border border-foreground/15 px-2.5 py-1 transition hover:bg-foreground/5"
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
              className="cursor-pointer text-accent hover:underline"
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
              className="cursor-pointer text-danger hover:underline"
            >
              Clear
            </button>
          )}
        </span>
      </div>
    </div>
  );
}