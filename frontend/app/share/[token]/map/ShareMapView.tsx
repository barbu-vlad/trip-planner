"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useShare, type ShareItem } from "@/lib/shareContext";
import { fmtDate, money } from "@/lib/types";
import { useRouteLegs } from "@/lib/useRouteLegs";
import { useStatusFilter, passesStatusFilter } from "@/lib/statusFilter";
import { StatusFilterChips } from "@/components/StatusFilterChips";
import { faSvg } from "@/components/Icon";
import { bulletMeta } from "@/components/TimelineBullet";

/**
 * Read-only shared map: the trip's stays, activities and transports as
 * markers (draft ones get the gray halo), the driving route between them,
 * and the same global draft/confirmed filter as the app. Nothing interactive
 * beyond panning/zooming — no editing affordances at all.
 */

const markerHtml = (svg: string, bg: string, draft: boolean) =>
  `<div class="trip-marker${draft ? " trip-marker-draft" : ""}" style="background:${bg}">${svg}</div>`;

const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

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
  const { waypoints } = useRouteLegs(routeArgs);
  const [line, setLine] = useState<[number, number][] | null>(null);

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
    const map = L.map(mapEl.current, { zoomControl: false });
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    L.control.zoom({ position: "bottomright" }).addTo(map);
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

    const popupFor = (item: ShareItem, when: string | null) =>
      `<strong>${esc(item.title || item.name || "Item")}</strong>` +
      (item.description ? `<br>${esc(item.description.slice(0, 160))}` : "") +
      (when ? `<br>${when}` : "") +
      (Number(item.cost_ron || 0) > 0 ? `<br>${money(item.cost_ron, cur)}` : "");

    for (const s of stays) {
      if (s.lat == null || s.lng == null) continue;
      const when =
        s.check_in && s.check_out ? `${fmtDate(s.check_in)} → ${fmtDate(s.check_out)}` : null;
      const m = L.marker([s.lat, s.lng], {
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg("bed", { size: 13 }), "#2563EB", s.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      }).bindPopup(popupFor(s, when));
      layer.addLayer(m);
      bounds.extend([s.lat, s.lng]);
    }
    for (const a of acts) {
      if (a.lat == null || a.lng == null) continue;
      const when = a.activity_date ? fmtDate(a.activity_date) : null;
      // Same bullet icon + tint as the itinerary rail (pin/mountain/compass/car).
      const actMeta = bulletMeta("activity", a.category);
      const m = L.marker([a.lat, a.lng], {
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg(actMeta.icon, { size: 12 }), actMeta.color, a.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      }).bindPopup(popupFor(a, when));
      layer.addLayer(m);
      bounds.extend([a.lat, a.lng]);
    }
    for (const t of trans) {
      if (t.lat == null || t.lng == null) continue;
      const when = t.transport_date ? fmtDate(t.transport_date) : null;
      // Same bullet icon + tint as the itinerary rail (taxi/ferry/train/bus/car).
      const trMeta = bulletMeta("transport", t.category);
      const m = L.marker([t.lat, t.lng], {
        icon: L.divIcon({
          className: "",
          html: markerHtml(faSvg(trMeta.icon, { size: 12 }), trMeta.color, t.plan_status === "draft"),
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        }),
      }).bindPopup(popupFor(t, when));
      layer.addLayer(m);
      bounds.extend([t.lat, t.lng]);
    }
    if (line && line.length > 1) {
      layer.addLayer(
        L.polyline(line, { color: "#2563EB", weight: 4, opacity: 0.65, dashArray: "1 7" })
      );
    }
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [40, 40] });
  }, [ready, stays, acts, trans, line, cur]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <StatusFilterChips />
        <p className="text-xs text-muted">
          Read-only map — gray halos mark draft items. Map data © OpenStreetMap
          contributors · routing by OSRM.
        </p>
      </div>
      <div className="glass overflow-hidden rounded-2xl">
        <div ref={mapEl} className="h-[60vh] min-h-[380px] w-full" />
      </div>
    </div>
  );
}