"use client";

/**
 * Shared driving-leg computation for a trip, borrowed from the map page:
 * builds the timeline-ordered waypoint list (airport → per-day events →
 * airport), asks OSRM for the best driving route through them, and returns
 * one leg per consecutive waypoint pair (km + minutes).
 *
 * The result is cached for the session (keyed by the waypoint coordinates),
 * so visiting the itinerary and the map back-to-back only hits OSRM once.
 * TripMap keeps its own richer call because it also needs the route geometry
 * for drawing polylines.
 */

import { useEffect, useState } from "react";
import { orderDayItems } from "@/lib/dayRoute";

export const AIRPORT = { name: "Edinburgh Airport (EDI)", lat: 55.95, lng: -3.3725 };

export interface TravelLeg {
  from: string;
  to: string;
  /** Road distance in km. */
  km: number;
  /** Estimated driving time in minutes. */
  minutes: number;
  /** Date of the destination waypoint (null for the airport legs). */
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
  date: string | null;
}

interface RouteResult {
  legs: TravelLeg[];
  waypoints: RouteWaypoint[];
}

/** Session cache — OSRM's demo server is rate-limited, so never refetch the
 *  same waypoint sequence within a session. */
let cache: { key: string; result: RouteResult } | null = null;
const inflight = new Map<string, Promise<RouteResult>>();

/** Builds the waypoint list in timeline order, mirroring TripMap:
 *  airport → (per day: check out, activities/transports, check in) → airport.
 *  Consecutive identical coordinates are skipped. */
export function buildWaypoints(args: {
  accommodations: { id: number; name: string; lat: number | null; lng: number | null; check_in: string | null; check_out: string | null }[];
  activities: { id: number; title: string; lat: number | null; lng: number | null; activity_date: string | null }[];
  transports: { id: number; title: string; lat: number | null; lng: number | null; transport_date: string | null }[];
}): RouteWaypoint[] {
  const wps: RouteWaypoint[] = [];
  const push = (wp: RouteWaypoint) => {
    const last = wps[wps.length - 1];
    if (
      last &&
      Math.abs(last.lat - wp.lat) < 1e-5 &&
      Math.abs(last.lng - wp.lng) < 1e-5
    )
      return;
    wps.push(wp);
  };

  push({ key: "airport-start", name: AIRPORT.name, lat: AIRPORT.lat, lng: AIRPORT.lng, date: null });

  const events: { date: string | null; order: number; isAct: boolean; wp: RouteWaypoint }[] = [];
  for (const s of args.accommodations) {
    if (s.lat == null || s.lng == null) continue;
    const base = { name: s.name, lat: s.lat, lng: s.lng, date: null as string | null };
    if (s.check_out)
      events.push({ date: s.check_out, order: 1, isAct: false, wp: { key: `checkout-${s.id}`, ...base, date: s.check_out } });
    if (s.check_in)
      events.push({ date: s.check_in, order: 3, isAct: false, wp: { key: `checkin-${s.id}`, ...base, date: s.check_in } });
  }
  for (const act of args.activities) {
    if (act.lat == null || act.lng == null) continue;
    events.push({
      date: act.activity_date,
      order: 2,
      isAct: true,
      wp: { key: `activity-${act.id}`, name: act.title, lat: act.lat, lng: act.lng, date: act.activity_date },
    });
  }
  for (const t of args.transports) {
    if (t.lat == null || t.lng == null) continue;
    events.push({
      date: t.transport_date,
      order: 2,
      isAct: false,
      wp: { key: `transport-${t.id}`, name: t.title, lat: t.lat, lng: t.lng, date: t.transport_date },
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

  // Return to the airport at the end of the trip.
  push({ key: "airport-end", name: AIRPORT.name, lat: AIRPORT.lat, lng: AIRPORT.lng, date: null });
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
      date: waypoints[i + 1]?.date ?? null,
    }));
    return { legs, waypoints };
  } finally {
    clearTimeout(timeout);
  }
}

/** Drives legs + waypoints for a trip's content. Empty until data loads or
 *  if OSRM is unreachable (the pages simply hide the connectors). Callers
 *  pass their already-loaded trip data so this hook never refetches it. */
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
    const key = waypoints.map((p) => `${p.lat},${p.lng}`).join(";");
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