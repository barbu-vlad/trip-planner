/**
 * Optimal-day-route ordering for the itinerary.
 *
 * A day starts where the traveller sleeps (the stay they check out of that
 * morning, or the stay covering the night before) and ends where they check
 * in that evening. The day's activities are re-ordered along the shortest
 * path between those two anchors — nearest-neighbour build-up refined by
 * 2-opt segment reversals — so the timeline reads like a sensible day's
 * driving route instead of an arbitrary list order.
 *
 * Pure geometry (great-circle km) is enough here: the ordering only needs
 * relative distances, and OSRM refines the actual drive when legs are drawn.
 */

export interface RoutePoint {
  lat: number;
  lng: number;
}

const EARTH_R = 6371;

/** Great-circle distance in km. */
export function haversineKm(a: RoutePoint, b: RoutePoint): number {
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const sa = Math.sin(dLat / 2);
  const sb = Math.sin(dLng / 2);
  const h =
    sa * sa +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      sb *
      sb;
  return 2 * EARTH_R * Math.asin(Math.sqrt(h));
}

/**
 * Order `items` along the cheapest path from `start` to `end` (either anchor
 * optional). Nearest-neighbour from the start anchor, then 2-opt reversals
 * of inner segments until nothing improves. Anchors stay pinned at the ends.
 */
export function orderAlongRoute<T extends RoutePoint>(
  items: T[],
  start: RoutePoint | null,
  end: RoutePoint | null
): T[] {
  const n = items.length;
  if (n <= 2) return items;

  const cost = (seq: T[]): number => {
    const full = start ? [start, ...seq] : [...seq];
    if (end) full.push(end);
    let d = 0;
    for (let i = 1; i < full.length; i++) d += haversineKm(full[i - 1], full[i]);
    return d;
  };

  // Nearest-neighbour build-up.
  let seq: T[];
  if (!start) {
    seq = [...items];
  } else {
    const rem = [...items];
    seq = [];
    let cur: RoutePoint = start;
    while (rem.length) {
      let bi = 0;
      let bd = Infinity;
      for (let i = 0; i < rem.length; i++) {
        const d = haversineKm(cur, rem[i]);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      const [it] = rem.splice(bi, 1);
      seq.push(it);
      cur = it;
    }
  }

  // 2-opt: reverse inner segments while the path gets cheaper. Reversals
  // never swallow a pinned anchor (lo/last bound the mutable span).
  const lo = start ? 1 : 0;
  const last = end ? n - 2 : n - 1;
  let cur = cost(seq);
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 60) {
    improved = false;
    for (let i = lo; i < n - 1; i++) {
      for (let j = i + 1; j <= last; j++) {
        const cand = [
          ...seq.slice(0, i),
          ...seq.slice(i, j + 1).reverse(),
          ...seq.slice(j + 1),
        ];
        const c = cost(cand);
        if (c < cur - 1e-9) {
          seq = cand;
          cur = c;
          improved = true;
        }
      }
    }
  }
  return seq;
}

export interface DayAnchorStay {
  lat: number | null;
  lng: number | null;
  check_in: string | null;
  check_out: string | null;
}

/**
 * The day's anchors: departure = the stay checked out of that morning (or
 * the stay covering the date), arrival = the stay checked into that evening.
 */
export function dayRouteAnchors(
  date: string,
  stays: DayAnchorStay[]
): { start: RoutePoint | null; end: RoutePoint | null } {
  const pt = (s: DayAnchorStay | undefined): RoutePoint | null =>
    s && s.lat != null && s.lng != null ? { lat: s.lat, lng: s.lng } : null;
  const checkout = stays.find((s) => s.check_out === date);
  const covering = stays.find(
    (s) => s.check_in != null && s.check_out != null && s.check_in <= date && s.check_out >= date
  );
  const checkin = stays.find((s) => s.check_in === date);
  return { start: pt(checkout) ?? pt(covering), end: pt(checkin) };
}

/**
 * Re-order one day's items along the optimal route. Items without
 * coordinates keep their relative position at the end of the day's block;
 * days with fewer than two located items are returned untouched.
 */
export function orderDayItems<T extends { lat: number | null; lng: number | null }>(
  dayItems: T[],
  stays: DayAnchorStay[],
  date: string
): T[] {
  const located = dayItems.filter((it) => it.lat != null && it.lng != null);
  const unlocated = dayItems.filter((it) => it.lat == null || it.lng == null);
  if (located.length <= 1) return dayItems;
  const { start, end } = dayRouteAnchors(date, stays);
  const sorted = orderAlongRoute(
    located as (T & RoutePoint)[],
    start,
    end
  );
  return [...sorted, ...unlocated];
}