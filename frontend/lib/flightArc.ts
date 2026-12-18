/**
 * Flight arcs for the trip map.
 *
 * Flights carry no coordinates — just a free-form route string ("OTP-LHR",
 * "Departure → Edinburgh (EDI)"). This module extracts the airport names /
 * IATA codes from that text and resolves them to real coordinates through
 * Nominatim (the same service the map search already uses), caching the
 * results in localStorage so repeat visits cost zero requests. Nothing is
 * hardcoded: whatever the booking says is what gets drawn.
 */

import { prefGet, prefSet } from "./consent";

export interface AirportRef {
  code: string | null;
  name: string | null;
}

export interface ResolvedPoint {
  lat: number;
  lng: number;
  /** Human label (the code, or a short name) — used as the dedupe key. */
  label: string;
}

/** Words that carry no place information ("Departure", "Return", …). */
const PLACEHOLDER = /^(departure|depart|return|home|arrival|arrivals|to|from|flight|trip|outbound|inbound|back)$/i;

/**
 * Split a route string into airport references, one per "side" (arrows,
 * dashes and commas separate sides). Each side yields a code (any 3-letter
 * uppercase token) and/or a name (the leftover words). Sides that carry
 * nothing but placeholders come back with both fields null.
 */
export function parseFlightRefs(route: string | null): AirportRef[] {
  if (!route) return [];
  const sides = route
    .split(/\s*(?:→|←|⇄|->|<-|–|—)\s*|-|\s+(?:to|to\s+the)\s+|\s*,\s*/i)
    .filter((s) => s.trim().length > 0);
  return sides.map((side) => {
    const codeMatch = side.match(/\b([A-Z]{3})\b/);
    const code: string | null = codeMatch ? codeMatch[1] : null;
    const raw = side
      .replace(/\b[A-Z]{3}\b/g, " ") // drop the code
      .replace(/[()[\]]/g, " ")
      .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
      .trim();
    // "Edinburgh" stays; "Departure"/"Return" carry no place.
    const name: string | null = raw && !PLACEHOLDER.test(raw) ? raw : null;
    return { code, name };
  });
}

/**
 * Extract big boarding-pass endpoint codes/short labels without false-matching
 * lowercase words like "Departure → Edinburgh (EDI)" as "URE → EDI".
 * Only treats uppercase 3-letter tokens (\b[A-Z]{3}\b) as IATA airport codes.
 */
export function extractBoardingEndpoints(
  route: string | null | undefined
): [string, string] | null {
  if (!route) return null;
  const refs = parseFlightRefs(route);
  if (refs.length < 2) return null;
  const a = refs[0];
  const b = refs[refs.length - 1];
  // Require at least one genuine uppercase 3-letter IATA code across the pair.
  if (!a.code && !b.code) return null;
  const fmtSide = (r: AirportRef, fallback: string) => {
    if (r.code) return r.code;
    if (r.name) {
      const firstWord = r.name.split(/\s+/)[0];
      return firstWord.length <= 10 ? firstWord : `${firstWord.slice(0, 9)}…`;
    }
    return fallback;
  };
  return [fmtSide(a, "ORIGIN"), fmtSide(b, "DEST")];
}

/** Draw a pair only when it isn't the same point (or its reverse). */
function samePoint(a: ResolvedPoint, b: ResolvedPoint) {
  return a.label === b.label || (a.lat === b.lat && a.lng === b.lng);
}

// ---------- Nominatim resolution (cached) ----------

// v2: labels now carry the airport's full name, not just the code — old
// entries would keep showing bare codes.
const CACHE_KEY = "airport-coords-v2";
const TTL_MS = 90 * 24 * 3600 * 1000; // 90 days

type CacheEntry = { lat: number; lng: number; label: string; at: number } | { miss: true; at: number };

function readCache(): Record<string, CacheEntry> {
  try {
    return JSON.parse(prefGet(CACHE_KEY) || "{}");
  } catch {
    return {};
  }
}

function writeCache(cache: Record<string, CacheEntry>) {
  try {
    prefSet(CACHE_KEY, JSON.stringify(cache));
  } catch {
    /* private mode / quota — arcs still work, just without caching */
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** In-flight dedupe: two cards resolving "OTP" at once share one request. */
const inflight = new Map<string, Promise<ResolvedPoint | null>>();

/**
 * Resolve one airport reference: a bare IATA code first (Nominatim indexes
 * them — "OTP" hits Otopeni exactly), then "<code> Airport", then name
 * variants. Misses are cached too, so a hopeless string costs one lookup
 * per 90 days instead of one per page load. The label is the airport's
 * FULL name ("Edinburgh Airport"), not the bare code.
 */
async function geocode(ref: AirportRef, cache: Record<string, CacheEntry>): Promise<ResolvedPoint | null> {
  const key = ref.code ?? ref.name!;
  const hit = cache[key];
  if (hit && Date.now() - hit.at < TTL_MS) {
    if ("miss" in hit) return null;
    return { lat: hit.lat, lng: hit.lng, label: hit.label };
  }
  const pending = inflight.get(key);
  if (pending) return pending;
  const run = (async (): Promise<ResolvedPoint | null> => {
    const queries: string[] = ref.code
      ? [ref.code, `${ref.code} Airport`]
      : [`${ref.name} Airport`, ref.name!];
    for (const q of queries) {
      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`
        );
        const data = (await res.json()) as { lat?: string; lon?: string; display_name?: string }[];
        if (Array.isArray(data) && data[0]?.lat && data[0]?.lon) {
          const parsedLat = Number(data[0].lat);
          const parsedLng = Number(data[0].lon);
          if (!Number.isFinite(parsedLat) || !Number.isFinite(parsedLng)) continue;
          // Full display name ("Aeroportul Henri Coandă - Otopeni (OTP)",
          // "Edinburgh Airport") — cards show it, not just the code.
          const first = (data[0].display_name || "").split(",")[0].trim();
          const label = ref.code
            ? first.includes(ref.code)
              ? first
              : `${first} (${ref.code})`
            : first || ref.name!;
          const entry: CacheEntry = {
            lat: parsedLat,
            lng: parsedLng,
            label,
            at: Date.now(),
          };
          cache[key] = entry;
          writeCache(cache);
          return { lat: entry.lat, lng: entry.lng, label };
        }
      } catch {
        /* network hiccup — try the next query variant */
      }
      await sleep(1100); // Nominatim asks for ≤1 request/second
    }
    cache[key] = { miss: true, at: Date.now() };
    writeCache(cache);
    return null;
  })();
  inflight.set(key, run);
  try {
    return await run;
  } finally {
    inflight.delete(key);
  }
}

/**
 * Human route for display: "Edinburgh Airport (EDI) → Otopeni (OTP)" —
 * both endpoints resolved to their full names. Null when the route text
 * doesn't name two airports (caller shows the raw route instead).
 */
export async function resolveRouteDisplay(route: string): Promise<string | null> {
  const refs = parseFlightRefs(route).filter((r) => r.code || r.name);
  if (refs.length < 2) return null;
  const cache = readCache();
  const parts: string[] = [];
  for (const ref of refs.slice(0, 2)) {
    const pt = await geocode(ref, cache);
    if (!pt) return null;
    parts.push(pt.label);
  }
  return parts.join(" → ");
}

export interface FlightArc {
  points: [number, number][];
  status?: string | null;
}

/**
 * Resolve every flight's route text to drawable arches. Sequential on
 * purpose (Nominatim rate limit); the caller should ignore stale results.
 */
export async function resolveFlightArcs(
  flights: { route: string | null; plan_status?: string | null }[]
): Promise<FlightArc[]> {
  const cache = readCache();
  const seen = new Set<string>();
  const arcs: FlightArc[] = [];
  for (const f of flights) {
    const refs = parseFlightRefs(f.route);
    // Consecutive sides form the legs: A→B, B→C for a connecting itinerary.
    for (let i = 0; i + 1 < refs.length; i++) {
      const a = await geocode(refs[i], cache);
      const b = await geocode(refs[i + 1], cache);
      if (!a || !b || samePoint(a, b)) continue;
      const key = [a.label, b.label].sort().join("-");
      if (seen.has(key)) continue;
      seen.add(key);
      const points = arcLatLngs(a, b);
      if (points) arcs.push({ points, status: f.plan_status });
      await sleep(200);
    }
  }
  return arcs;
}

/**
 * Points of a quadratic-bezier arch between two coordinates — the classic
 * "flight path" curve. The control point sits perpendicular to the segment,
 * capped so short hops stay subtle. Returns null for identical points.
 */
export function arcLatLngs(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
  steps = 48
): [number, number][] | null {
  if (
    !Number.isFinite(a?.lat) ||
    !Number.isFinite(a?.lng) ||
    !Number.isFinite(b?.lat) ||
    !Number.isFinite(b?.lng)
  ) {
    return null;
  }
  const dx = b.lng - a.lng;
  const dy = b.lat - a.lat;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return null;
  // Perpendicular unit vector; the arc bulges to the left of the heading.
  const off = Math.min(dist * 0.22, 9);
  const cx = (a.lng + b.lng) / 2 + (-dy / dist) * off;
  const cy = (a.lat + b.lat) / 2 + (dx / dist) * off;
  const pts: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    pts.push([
      u * u * a.lat + 2 * u * t * cy + t * t * b.lat,
      u * u * a.lng + 2 * u * t * cx + t * t * b.lng,
    ]);
  }
  return pts;
}