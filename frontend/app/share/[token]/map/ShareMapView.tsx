"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useShare, type ShareItem } from "@/lib/shareContext";
import { useRouteLegs, fmtDuration } from "@/lib/useRouteLegs";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { faSvg } from "@/components/Icon";
import { bulletMeta } from "@/components/TimelineBullet";

/**
 * Read-only shared map: the trip's stays, activities and transports as
 * markers (draft ones get the gray halo), the driving route between them,
 * and the same global draft/confirmed filter as the app. Fully static for
 * viewers — no panning, zooming, controls, popups or click handlers; the
 * map frames the whole trip and is a picture, not a tool.
 */

const dayLabel = (d: string) =>
  new Date(`${d}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

const chipCls = (active: boolean) =>
  `inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-sm whitespace-nowrap transition-all ${
    active
      ? "bg-accent text-accent-foreground shadow-md shadow-accent/25"
      : "bg-foreground/[0.05] hover:bg-foreground/[0.1] dark:bg-foreground/[0.08] dark:hover:bg-foreground/[0.14]"
  }`;

const markerHtml = (svg: string, bg: string, draft: boolean) =>
  `<div class="trip-marker${draft ? " trip-marker-draft" : ""}" style="background:${bg}">${svg}</div>`;

export default function ShareMapView() {
  const { data } = useShare();
  const statusFilter = useStatusFilter();
  const cur = data.trip.currency || "RON";
  const mapEl = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerRef = useRef<L.LayerGroup | null>(null);
  const [ready, setReady] = useState(false);

  const filter = <T extends ShareItem>(list: T[]) =>
    list.filter((x) => passesStatusFilter(x.plan_status, statusFilter));
  const stays = useMemo(() => filter(data.accommodations), [data, statusFilter]);
  const acts = useMemo(() => filter(data.activities), [data, statusFilter]);
  const trans = useMemo(() => filter(data.transports), [data, statusFilter]);

  // Driving route between the visible waypoints (public OSRM, same as app).
  // useRouteLegs wants the app's stricter row shapes — adapt the share items.
  const routeArgs = useMemo(
    () => ({
      accommodations: stays.map((s) => ({
        id: s.id,
        name: s.name ?? "",
        lat: s.lat ?? null,
        lng: s.lng ?? null,
        check_in: s.check_in ?? null,
        check_out: s.check_out ?? null,
      })),
      activities: acts.map((a) => ({
        id: a.id,
        title: a.title ?? "",
        lat: a.lat ?? null,
        lng: a.lng ?? null,
        activity_date: a.activity_date ?? null,
      })),
      transports: trans.map((t) => ({
        id: t.id,
        title: t.title ?? "",
        lat: t.lat ?? null,
        lng: t.lng ?? null,
        transport_date: t.transport_date ?? null,
      })),
      loading: false,
    }),
    [stays, acts, trans]
  );
  const { waypoints, legs } = useRouteLegs(routeArgs);
  const [line, setLine] = useState<[number, number][] | null>(null);

  /* ---------- Segment list + day filter ----------
     The chips filter ONLY the list below — the map above is a static
     picture of the whole trip and never reacts to them. */
  const [dayFilter, setDayFilter] = useState<string | null>(null);
  const days = useMemo(() => {
    const set = new Set<string>();
    for (const l of legs) if (l.date) set.add(l.date);
    return [...set].sort();
  }, [legs]);
  const visibleLegs = useMemo(
    () => (dayFilter ? legs.filter((l) => l.date === dayFilter) : legs),
    [legs, dayFilter]
  );

  useEffect(() => {
    if (waypoints.length < 2) {
      setLine(null);
      return;
    }
    const coords = waypoints.map((p) => `${p.lng},${p.lat}`).join(";");
    let cancelled = false;
    fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=full&geometries=geojson`
    )
      .then((r) => r.json())
      .then((d) => {
        if (cancelled) return;
        const c: [number, number][] | undefined = d?.routes?.[0]?.geometry?.coordinates;
        setLine(c ? c.map(([lng, lat]) => [lat, lng]) : null);
      })
      .catch(() => {
        if (!cancelled) setLine(null);
      });
    return () => {
      cancelled = true;
    };
  }, [waypoints]);

  // Init the map once.
  useEffect(() => {
    if (!mapEl.current || mapRef.current) return;
    // Shared links get a fully static map: no dragging, pinch/scroll/double-
    // click/box zoom, keyboard navigation, tap handlers or zoom controls.
    const map = L.map(mapEl.current, {
      zoomControl: false,
      dragging: false,
      touchZoom: false,
      doubleClickZoom: false,
      scrollWheelZoom: false,
      boxZoom: false,
      keyboard: false,
    });
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    setReady(true);
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
    };
  }, []);

  // (Re)draw markers + route whenever the data or the filter changes.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!ready || !map || !layer) return;
    layer.clearLayers();
    const bounds = L.latLngBounds([]);

    for (const s of stays) {
      if (s.lat == null || s.lng == null) continue;
      const m = L.marker([s.lat, s.lng], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg("bed", { size: 13 }), "#2563EB", s.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      });
      layer.addLayer(m);
      bounds.extend([s.lat, s.lng]);
    }
    for (const a of acts) {
      if (a.lat == null || a.lng == null) continue;
      // Same bullet icon + tint as the itinerary rail (pin/mountain/compass/car).
      const actMeta = bulletMeta("activity", a.category);
      const m = L.marker([a.lat, a.lng], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg(actMeta.icon, { size: 12 }), actMeta.color, a.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      });
      layer.addLayer(m);
      bounds.extend([a.lat, a.lng]);
    }
    for (const t of trans) {
      if (t.lat == null || t.lng == null) continue;
      // Same bullet icon + tint as the itinerary rail (taxi/ferry/train/bus/car).
      const trMeta = bulletMeta("transport", t.category);
      const m = L.marker([t.lat, t.lng], {
        interactive: false,
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg(trMeta.icon, { size: 12 }), trMeta.color, t.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      });
      layer.addLayer(m);
      bounds.extend([t.lat, t.lng]);
    }
    if (line && line.length > 1) {
      layer.addLayer(
        L.polyline(line, {
          color: "#2563EB",
          weight: 4,
          opacity: 0.65,
          dashArray: "1 7",
          interactive: false,
        })
      );
    }
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40] });
  }, [ready, stays, acts, trans, line, cur]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <StatusFilterChips />
        <p className="text-xs text-muted">
          Read-only map — a static overview; gray halos mark draft items. Map
          data © OpenStreetMap contributors · routing by OSRM.
        </p>
      </div>
      <div className="glass overflow-hidden rounded-2xl">
        <div ref={mapEl} className="h-[60vh] min-h-[380px] w-full" />
      </div>

      {/* Day filter for the segment list only — the map stays static. */}
      {days.length > 0 && (
        <div
          role="group"
          aria-label="Filter segments by day"
          className="no-scrollbar flex items-center gap-1.5 overflow-x-auto"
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
      )}

      {/* The driving segments between the trip's stops — names only, the
          map never reacts to the day filter. */}
      {visibleLegs.length > 0 && (
        <div className="glass overflow-hidden rounded-2xl">
          <ul aria-label="Route segments" className="divide-y divide-foreground/8">
            {visibleLegs.map((l, i) => (
              <li
                key={`${l.from}-${l.to}-${i}`}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
              >
                <span className="min-w-0 truncate">
                  {l.from} <span className="text-muted">→</span> {l.to}
                </span>
                <span className="shrink-0 text-xs tabular-nums text-muted">
                  {Math.round(l.km)} km · ~{fmtDuration(l.minutes)}
                </span>
              </li>
            ))}
          </ul>
          <p className="border-t border-foreground/8 px-3.5 py-2 text-xs text-muted">
            The day filter only narrows this list — the map above always shows
            the whole trip.
          </p>
        </div>
      )}
    </div>
  );
}