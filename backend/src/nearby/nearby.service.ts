import { Injectable } from "@nestjs/common";

/**
 * Server-side proxy for the Overpass "nearby POIs" query used by the trip
 * map. Two reasons it exists:
 *
 *  • The public overpass-api.de instance runs hot and answers 502 "at
 *    capacity" under load; from the server we can retry with the backoff
 *    they recommend, which the browser can't afford inside a popup.
 *  • Results are cached per ~100 m grid cell for a day — clicking around
 *    the same area (or several users opening the same trip) hits the cache
 *    instead of the API, and the public instance stays happy.
 */

const OVERPASS = "https://overpass-api.de/api/interpreter";
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 300;

interface CacheEntry {
  at: number;
  elements: unknown[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

@Injectable()
export class NearbyService {
  private cache = new Map<string, CacheEntry>();

  /**
   * The Overpass query for notable POIs around (lat, lng). `nwr` (nodes +
   * ways + relations) matters: parks, airports and buildings are often
   * mapped as areas, so a nodes-only scan misses them; `out center` gives
   * representative coordinates for every element type.
   */
  private queryFor(lat: number, lng: number, radius: number) {
    const around = `around:${radius},${lat},${lng}`;
    return (
      `[out:json][timeout:15];(` +
      `nwr["tourism"~"^(attraction|museum|viewpoint|artwork|gallery|zoo|theme_park|aquarium)$"](${around});` +
      `nwr["historic"~"^(monument|castle|fort|ruins|memorial|archaeological_site|city_gate|historic_buildings)$"](${around});` +
      `nwr["leisure"~"^(park|garden)$"](${around});` +
      `nwr["natural"~"^(peak|beach)$"](${around});` +
      `nwr["amenity"~"^(theatre|cinema|airport|place_of_worship)$"](${around});` +
      `nwr["aeroway"="aerodrome"](${around});` +
      `);out center 50;`
    );
  }

  /** Cached POI elements for a point; throws when Overpass stays unreachable
   *  and we have nothing cached for the cell. */
  async getNearby(
    lat: number,
    lng: number,
    radius: number
  ): Promise<{ elements: unknown[]; cached: boolean; stale?: boolean }> {
    // ~100 m grid cell — cache hits for "the same spot" clicks without
    // storing per-pixel keys.
    const key = `${lat.toFixed(3)},${lng.toFixed(3)},${radius}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
      return { elements: hit.elements, cached: true };
    }
    let elements: unknown[];
    try {
      elements = await this.fetchOverpass(this.queryFor(lat, lng, radius));
    } catch (e) {
      // Overpass unreachable (capacity 502s, broken mirrors) — serve the last
      // known result for this cell if we have one. POI data changes slowly;
      // slightly stale beats "nearby search unavailable".
      if (hit) return { elements: hit.elements, cached: true, stale: true };
      throw e;
    }
    this.cache.set(key, { at: Date.now(), elements });
    // Evict oldest entries beyond the cap (Map iterates in insertion order).
    while (this.cache.size > CACHE_MAX) {
      const oldest = this.cache.keys().next().value;
      if (oldest === undefined) break;
      this.cache.delete(oldest);
    }
    return { elements, cached: false };
  }

  /** Fetch with the retry-with-backoff the Overpass docs prescribe for 502s. */
  private async fetchOverpass(query: string): Promise<unknown[]> {
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      if (attempt > 0) await sleep(1000 * attempt); // 1 s, 2 s backoff
      try {
        const res = await fetch(`${OVERPASS}?data=${encodeURIComponent(query)}`, {
          signal: AbortSignal.timeout(15000),
          headers: { "User-Agent": "trip-planner/1.0 (self-hosted trip planner)" },
        });
        if (!res.ok) throw new Error(`overpass ${res.status}`);
        // Broken instances answer 200 with an HTML error page — JSON.parse
        // throws on those and the loop retries.
        const json = (await res.json()) as { elements?: unknown };
        if (!Array.isArray(json?.elements)) throw new Error("overpass: malformed response");
        return json.elements;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr instanceof Error ? lastErr : new Error("overpass unreachable");
  }
}