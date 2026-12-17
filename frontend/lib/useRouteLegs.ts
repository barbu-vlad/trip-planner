"use client";

/**
 * Shared driving-leg computation for a trip:
 * builds the timeline-ordered waypoint list (airport → per-day events →
 * airport when applicable), asks OSRM for the best driving route through them,
 * and returns one leg per consecutive waypoint pair (km + minutes).
 */

import { useEffect, useState } from "react";
import { orderDayItems } from "@/lib/dayRoute";
import { isValidCoord } from "@/lib/map-theme";

export const AIRPORT = { name: "Edinburgh Airport (EDI)", lat: 55.95, lng: -3.3725 };

export interface TravelLeg {
  from: string;
  to: string;
  /** Road distance in km. */
  km: number;
  /** Estimated driving time in minutes. */
  minutes: number;
  /** Date of the leg (departure date if leaving an overnight stay, else destination date). */
  date: string | null;
}

export interface RouteWaypoint {
  /** Stable key so pages can map timeline events onto waypoints:
   *  "airport-start" | "airport-end" | "checkout-{id}" | "checkin-{id}" |
   *  "activity-{id}" | "transport-{id}". */
  key: string;
  name: string;
  lat: number;
  lng: number;
  /** Arrival / primary event date at this coordinate. */
  date: string | null;
  /** When consecutive events share this coordinate (e.g. Day 9 check-in and
   *  Day 10 check-out at the same stay), departDate stores the later departure
   *  date so outgoing legs (like the Day 10 return to the airport) carry Day 10. */
  departDate?: string | null;
}

interface RouteResult {
  legs: TravelLeg[];
  waypoints: RouteWaypoint[];
}

/** Great-circle distance in km (used to check whether the Scotland airport anchor fits this trip). */
function approxDistKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

/**
 * Returns the Edinburgh Airport anchor ONLY when the trip's geocoded stops sit
 * within the UK/Scotland region (~650 km of EDI) or when no stops are geocoded yet.
 * Prevents non-UK trips from trying to route a car from Scotland.
 */
export function resolveTripAirport(points: { lat?: unknown; lng?: unknown }[]): typeof AIRPORT | null {
  const valid = points.filter((p) => isValidCoord(p.lat, p.lng));
  if (valid.length === 0) return AIRPORT;
  const nearUk = valid.some(
    (p) => approxDistKm(Number(p.lat), Number(p.lng), AIRPORT.lat, AIRPORT.lng) <= 650
  );
  return nearUk ? AIRPORT : null;
}

/** Session cache — OSRM's demo server is rate-limited, so never refetch the
 *  same waypoint sequence within a session. */
let cache: { key: string; result: RouteResult } | null = null;
const inflight = new Map<string, Promise<RouteResult>>();

/** Builds the waypoint list in timeline order, mirroring TripMap:
 *  airport → (per day: check out, activities/transports, check in) → airport.
 *  Consecutive identical coordinates are merged while preserving departDate. */
export function buildWaypoints(args: {
  accommodations: { id: number; name: string; lat: number | null; lng: number | null; check_in: string | null; check_out: string | null }[];
  activities: { id: number; title: string; lat: number | null; lng: number | null; activity_date: string | null }[];
  transports: { id: number; title: string; lat: number | null; lng: number | null; transport_date: string | null }[];
}): RouteWaypoint[] {
  const wps: RouteWaypoint[] = [];
  const push = (wp: RouteWaypoint) => {
    if (!isValidCoord(wp.lat, wp.lng)) return;
    const cleanWp: RouteWaypoint = {
      ...wp,
      lat: Number(wp.lat),
      lng: Number(wp.lng),
    };
    const last = wps[wps.length - 1];
    if (
      last &&
      Math.abs(last.lat - cleanWp.lat) < 1e-5 &&
      Math.abs(last.lng - cleanWp.lng) < 1e-5
    ) {
      if (cleanWp.date) {
        if (!last.date) last.date = cleanWp.date;
        last.departDate = cleanWp.date;
      }
      return;
    }
    wps.push(cleanWp);
  };

  const airport = resolveTripAirport([
    ...args.accommodations,
    ...args.activities,
    ...args.transports,
  ]);

  if (airport) {
    push({ key: "airport-start", name: airport.name, lat: airport.lat, lng: airport.lng, date: null });
  }

  const events: { date: string | null; order: number; isAct: boolean; wp: RouteWaypoint }[] = [];
  for (const s of args.accommodations) {
    if (!isValidCoord(s.lat, s.lng)) continue;
    const base = { name: s.name, lat: Number(s.lat), lng: Number(s.lng), date: null as string | null };
    if (s.check_out)
      events.push({ date: s.check_out, order: 1, isAct: false, wp: { key: `checkout-${s.id}`, ...base, date: s.check_out } });
    if (s.check_in)
      events.push({ date: s.check_in, order: 3, isAct: false, wp: { key: `checkin-${s.id}`, ...base, date: s.check_in } });
  }
  for (const act of args.activities) {
    if (!isValidCoord(act.lat, act.lng)) continue;
    events.push({
      date: act.activity_date,
      order: 2,
      isAct: true,
      wp: { key: `activity-${act.id}`, name: act.title, lat: Number(act.lat), lng: Number(act.lng), date: act.activity_date },
    });
  }
  for (const t of args.transports) {
    if (!isValidCoord(t.lat, t.lng)) continue;
    events.push({
      date: t.transport_date,
      order: 2,
      isAct: false,
      wp: { key: `transport-${t.id}`, name: t.title, lat: Number(t.lat), lng: Number(t.lng), date: t.transport_date },
    });
  }
  events.sort((x, y) => {
    if (x.date === y.date) return x.order - y.order;
    if (!x.date) return 1;
    if (!y.date) return -1;
    return x.date.localeCompare(y.date);
  });

  // Re-order each day's activities along the optimal route between the day's
  // stay anchors, so the legs mirror the itinerary's displayed order.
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
      const ordered = orderDayItems(slots, args.accommodations, date);
      actIdx.forEach((k, pos) => {
        events[k] = ordered[pos].ev;
      });
    }
    di = dj;
  }

  for (const ev of events) push(ev.wp);

  if (airport) {
    push({ key: "airport-end", name: airport.name, lat: airport.lat, lng: airport.lng, date: null });
  }
  return wps;
}

async function fetchRoute(waypoints: RouteWaypoint[]): Promise<RouteResult> {
  const coords = waypoints.map((p) => `${p.lng},${p.lat}`).join(";");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20000);
  try {
    const r = await fetch(
      `https://router.project-osrm.org/route/v1/driving/${coords}?overview=false`,
      { signal: controller.signal }
    );
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const data = await r.json();
    if (data.code !== "Ok" || !data.routes?.length) throw new Error("OSRM error");
    const legsRaw: { distance: number; duration: number }[] = data.routes[0].legs || [];
    const legs: TravelLeg[] = legsRaw.map((leg, i) => ({
      from: waypoints[i]?.name ?? "",
      to: waypoints[i + 1]?.name ?? "",
      km: leg.distance / 1000,
      minutes: Math.round(leg.duration / 60),
      date:
        waypoints[i + 1]?.date ??
        waypoints[i]?.departDate ??
        waypoints[i]?.date ??
        null,
    }));
    return { legs, waypoints };
  } finally {
    clearTimeout(timeout);
  }
}

export function useRouteLegs(args: {
  accommodations: Parameters<typeof buildWaypoints>[0]["accommodations"];
  activities: Parameters<typeof buildWaypoints>[0]["activities"];
  transports: Parameters<typeof buildWaypoints>[0]["transports"];
  loading: boolean;
}) {
  const { accommodations, transports, activities, loading } = args;
  const [result, setResult] = useState<RouteResult | null>(() => cache?.result ?? null);

  useEffect(() => {
    if (loading) return;
    const waypoints = buildWaypoints({ accommodations, activities, transports });
    if (waypoints.length < 2) {
      setResult({ legs: [], waypoints });
      return;
    }
    const key = waypoints
      .map((p) => `${p.lat},${p.lng},${p.date ?? ""},${p.departDate ?? ""}`)
      .join(";");
    if (cache?.key === key) {
      setResult(cache.result);
      return;
    }
    let cancelled = false;
    const run = async (): Promise<RouteResult> => {
      let p = inflight.get(key);
      if (!p) {
        p = fetchRoute(waypoints).then((r) => {
          cache = { key, result: r };
          return r;
        });
        inflight.set(key, p);
      }
      return p;
    };
    run()
      .then((r) => {
        if (!cancelled) setResult(r);
      })
      .catch(() => {
        /* leave empty — connectors just don't render */
      });
    return () => {
      cancelled = true;
    };
  }, [loading, accommodations, activities, transports]);

  return { legs: result?.legs ?? [], waypoints: result?.waypoints ?? [] };
}

/** "1 h 45 min" / "35 min" from a minute count. */
export const fmtDuration = (minutes: number) => {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const rem = m % 60;
  return rem ? `${h} h ${rem} min` : `${h} h`;
};
