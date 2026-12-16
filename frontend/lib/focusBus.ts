import { useSyncExternalStore } from "react";

/**
 * One-shot handoff of "the item the user just added/updated through the
 * booking assistant" from ChatAssistant to the itinerary page. The assistant
 * sets the pending focus right before navigating; the itinerary consumes it
 * (takePendingFocus) once its data has loaded, then scrolls to and flashes
 * the card. A module-level store (same pattern as statusFilter) so it works
 * both across navigation and when the assistant closes on the itinerary page
 * itself.
 */

export interface PendingFocus {
  /** CRUD entity path segment: accommodations | flights | activities | transports. */
  entity: string;
  id: number;
}

let pending: PendingFocus | null = null;
const listeners = new Set<() => void>();

/** Record the item to focus after the assistant closes. */
export function setPendingFocus(f: PendingFocus) {
  pending = f;
  listeners.forEach((l) => l());
}

/** Read + clear the pending focus (called once by the itinerary page). */
export function takePendingFocus(): PendingFocus | null {
  const f = pending;
  pending = null;
  return f;
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Reactive view of the pending focus (null on the server / first paint). */
export function usePendingFocus(): PendingFocus | null {
  return useSyncExternalStore(
    subscribe,
    () => pending,
    () => null as PendingFocus | null
  );
}