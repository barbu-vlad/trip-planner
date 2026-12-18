"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useTrip } from "./trip";
import type { Accommodation, Activity, Flight, Transport } from "./types";

const TRIP_DATA_EVENT = "trip-data-changed";

/** Notify every mounted useTripData() hook for `slug` to re-fetch. */
export function notifyTripDataChanged(slug: string | null | undefined) {
  if (!slug || typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(TRIP_DATA_EVENT, { detail: { slug } }));
}

/** Loads all cost content (accommodations / flights / transports / activities)
 *  of the selected trip, each with its per-user assignments. */
export function useTripData() {
  const { slug } = useTrip();
  const [accommodations, setAccommodations] = useState<Accommodation[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [transports, setTransports] = useState<Transport[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!slug) return;
    try {
      setError(null);
      const [a, f, tr, act] = await Promise.all([
        api.list<Accommodation>(`/trips/${slug}/accommodations`),
        api.list<Flight>(`/trips/${slug}/flights`),
        api.list<Transport>(`/trips/${slug}/transports`),
        api.list<Activity>(`/trips/${slug}/activities`),
      ]);
      setAccommodations(a);
      setFlights(f);
      setTransports(tr);
      setActivities(act);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    setLoading(true);
    refresh();
  }, [refresh]);

  useEffect(() => {
    const onChanged = (e: Event) => {
      const detail = (e as CustomEvent<{ slug?: string }>).detail;
      if (!detail?.slug || detail.slug === slug) void refresh();
    };
    window.addEventListener(TRIP_DATA_EVENT, onChanged);
    return () => window.removeEventListener(TRIP_DATA_EVENT, onChanged);
  }, [slug, refresh]);

  return { accommodations, flights, transports, activities, loading, error, refresh };
}