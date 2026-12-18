"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "./auth";
import { prefGet, prefSet } from "./consent";
import type { Trip } from "./types";

const LAST_SLUG_KEY = "last_trip_slug";
const TOKEN_KEY = "trip_planner_admin_token";
const BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000";

interface TripState {
  trips: Trip[];
  trip: Trip | null;
  /** Slug from the URL (/scotland → "scotland"); null on the landing page. */
  slug: string | null;
  loading: boolean;
  error: string | null;
  /** Navigate to another trip (used by the header switcher). */
  goToTrip: (slug: string) => void;
  refreshTrips: () => Promise<void>;
}

const TripContext = createContext<TripState | null>(null);

/** First path segment, unless it belongs to a fixed route. "share" is the
 *  public read-only trip view — without reserving it, the shell treated every
 *  /share/<token> as a trip slug and the trip navigation replaced the shared
 *  view with links to /share/itinerary & friends. */
const RESERVED_SEGMENTS = new Set([
  "privacy",
  "cookies",
  "terms",
  "account",
  "admin",
  "audit",
  "map",
  "costs",
  "share",
  "share-target",
  "uploads",
  "api",
]);

function slugFromPath(pathname: string): string | null {
  const seg = pathname.split("/").filter(Boolean)[0];
  if (!seg || RESERVED_SEGMENTS.has(seg)) return null;
  return seg;
}

/**
 * Multi-trip context. The active trip is defined by the URL: trips live at
 * /{slug} (e.g. /scotland), so the slug is derived from the pathname and the
 * trip list is fetched once. useTrip() gives pages the active trip.
 */
export function TripProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user } = useAuth();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const urlSlug = slugFromPath(pathname);

  // Trips are private: the API filters the list by the caller's token
  // (admin → all, member → assigned, anonymous → empty). Reload whenever
  // the signed-in user changes so signing in reveals the assigned trips.
  const load = useCallback(async () => {
    try {
      setError(null);
      let token: string | null = null;
      try {
        token = localStorage.getItem(TOKEN_KEY);
      } catch {
        /* private mode */
      }
      const res = await fetch(`${BASE}/api/trips`, {
        cache: "no-store",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (res.status === 401) {
        // Token expired/invalid — treat as signed out.
        setTrips([]);
        return;
      }
      if (!res.ok) throw new Error(`API /trips failed (${res.status})`);
      const list: Trip[] = await res.json();
      setTrips(list);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load trips");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    load();
  }, [load, user?.id]);

  // Remember the last visited trip so legacy /map /costs links can redirect.
  useEffect(() => {
    if (urlSlug) {
      try {
        prefSet(LAST_SLUG_KEY, urlSlug);
      } catch {
        /* private mode */
      }
    }
  }, [urlSlug]);

  const goToTrip = useCallback(
    (slug: string) => {
      router.push(`/${slug}`);
    },
    [router]
  );

  const trip = useMemo(
    () => (urlSlug ? trips.find((t) => t.slug === urlSlug) ?? null : null),
    [trips, urlSlug]
  );

  const value = useMemo<TripState>(
    () => ({ trips, trip, slug: urlSlug, loading, error, goToTrip, refreshTrips: load }),
    [trips, trip, urlSlug, loading, error, goToTrip, load]
  );

  return <TripContext.Provider value={value}>{children}</TripContext.Provider>;
}

export function useTrip(): TripState {
  const ctx = useContext(TripContext);
  if (!ctx) throw new Error("useTrip must be used inside <TripProvider>");
  return ctx;
}

/** Slug of the last trip opened in this browser (for legacy redirects). */
export function lastVisitedSlug(): string | null {
  try {
    return prefGet(LAST_SLUG_KEY);
  } catch {
    return null;
  }
}