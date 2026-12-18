import { useSyncExternalStore } from "react";
import { prefGet, prefSet } from "./consent";

/**
 * Global draft/confirmed filter shared by the itinerary, the map and the
 * costs page. A tiny module-level store (persisted in localStorage) so the
 * selection survives navigation between the three views — changing it on one
 * page applies everywhere.
 */

export type StatusFilter = "all" | "confirmed" | "draft";

const KEY = "trip_status_filter";
const listeners = new Set<() => void>();

let current: StatusFilter = "all";
let hydrated = false;

/** Read the persisted choice once, on the client, and notify subscribers. */
function hydrate() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  try {
    const v = prefGet(KEY);
    if (v === "draft" || v === "confirmed" || v === "all") current = v;
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

export function setStatusFilter(v: StatusFilter) {
  current = v;
  try {
    prefSet(KEY, v);
  } catch {
    /* private mode */
  }
  listeners.forEach((l) => l());
}

/** True when an item's workflow state passes the current filter. */
export function passesStatusFilter(status: string | null | undefined, filter: StatusFilter) {
  return filter === "all" || (status ?? "confirmed") === filter;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!hydrated && typeof window !== "undefined") {
    // Defer localStorage hydration until after React finishes matching the
    // initial SSR snapshot ("all") across the whole component tree.
    window.setTimeout(hydrate, 0);
  }
  return () => {
    listeners.delete(fn);
  };
}

/** Reactive view of the global filter ("all" on the server / first paint). */
export function useStatusFilter(): StatusFilter {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => "all" as StatusFilter
  );
}