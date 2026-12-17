import { useSyncExternalStore } from "react";

/**
 * Hover handoff between the itinerary timeline and the (embedded) map.
 *
 * Two kinds of focus can be published:
 *  • "leg"  — a road-trip card is hovered: the map pulses the matching OSRM
 *    polyline AND its start/end pins, and shows a km/duration label on the
 *    segment.
 *  • "item" — an activity or stay card is hovered: the map pulses that
 *    item's pin and shows its name in a label beside it.
 *
 * Module-level store, same pattern as statusFilter/focusBus.
 */

export interface MapLegFocus {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  fromLabel: string;
  toLabel: string;
}

export interface MapItemFocus {
  /** CRUD entity the pin belongs to (used to find the marker). */
  entity: "accommodations" | "activities" | "transports";
  id: number;
  lat: number;
  lng: number;
  /** Name shown in the map label next to the pin. */
  label: string;
}

export type MapFocus =
  | ({ type: "leg" } & MapLegFocus)
  | ({ type: "item" } & MapItemFocus);

let current: MapFocus | null = null;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((l) => l());

/** Publish (or clear) a hovered road-trip leg. */
export function setMapLegFocus(f: MapLegFocus | null) {
  current = f ? { type: "leg", ...f } : null;
  notify();
}

/** Publish (or clear) a hovered activity/stay/transport pin. */
export function setMapItemFocus(f: MapItemFocus | null) {
  current = f ? { type: "item", ...f } : null;
  notify();
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

/** Reactive view of the current hover focus (null when nothing hovered). */
export function useMapFocus(): MapFocus | null {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => null as MapFocus | null
  );
}
