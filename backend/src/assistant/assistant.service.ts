import {
  BadGatewayException,
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from "@nestjs/common";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";
import { TripsService } from "../trips/trips.service";
import { ENTITIES } from "../costs/entities.config";
import type { TokenPayload } from "../auth/auth.service";

/** One booking proposal extracted by the model. */
export interface Proposal {
  entity: "accommodations" | "flights" | "activities" | "transports";
  action: "create" | "update" | "delete";
  id?: number;
  fields: Record<string, unknown>;
  /** Short human label for the proposal card. */
  label?: string;
}

export interface ChatResult {
  reply: string;
  items: Proposal[];
  /** True when the user's request had more entries than one batch; the UI
   *  shows a one-tap "Continue next batch" button. */
  hasMore?: boolean;
  trip: { slug: string; title: string; currency: string; start_date: string | null; end_date: string | null } | null;
}

const ENTITY_NAMES = Object.keys(ENTITIES) as Proposal["entity"][];

/**
 * Models sometimes answer with a nested object instead of a plain string
 * (e.g. description: {text: "..."} or {en: "..."}). Flatten anything readable
 * into a string instead of storing "[object Object]".
 */
function coerceText(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (Array.isArray(v)) return v.map(coerceText).filter(Boolean).join(" · ");
  if (v && typeof v === "object") {
    const strings = Object.values(v as Record<string, unknown>)
      .map(coerceText)
      .filter(Boolean);
    if (strings.length) return strings.join(" · ");
    return "";
  }
  return "";
}
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
/** Google Maps in any of its share forms (long, short, embed). */
const MAPS_RE = /https?:\/\/(?:www\.)?(?:google\.[a-z.]+\/maps|maps\.google\.|maps\.app\.goo\.gl|goo\.gl\/maps|maps\.app\.[a-z.]+)/i;
/** Wikipedia article link in any language (desktop or m. mobile host). */
const WIKI_RE = /https?:\/\/([a-z-]{2,3})\.(?:m\.)?wikipedia\.org\/wiki\/([^?#]+)/i;
const FETCH_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36";
const MAX_LINKS = 6;
const MAX_IMAGES = 6;
const MAX_PDFS = 4;
/** Cap on proposals per reply — kept small (8) so every batch fits reliably
 *  inside max_tokens with full descriptions, images & GPS enrichment. Larger
 *  requests continue cleanly in follow-up batches via "hasMore": true. */
const MAX_PROPOSALS = 8;
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const SYSTEM_PROMPT = `You are the booking assistant inside a trip-planner app. The user pastes links (Booking.com, airlines, activity sites), screenshots, PDF booking confirmations or plain text, and you extract structured bookings.

The app tracks four kinds of booking. Propose items for exactly these entities and fields (only include fields you are confident about; omit the rest):
- accommodations (hotels, apartments, chalets): name, location, address, lat, lng, check_in, check_out, check_in_time, check_out_time, nights, cost_ron, cost_currency, cost_original, booking_url, notes, sort_order, image_url, details
- flights: code (e.g. "FR838"), airline, booking_ref, route ("OTP-LHR"), flight_date, arr_date, dep_time ("14:35"), arr_time, dep_tz, arr_tz, duration_min, aircraft, dep_sched, arr_sched, cost_ron, cost_currency, cost_original, notes, sort_order
- activities — also where EXTRAS live (tours, tickets, entry fees, baggage fees, insurance, restaurants): title, description, activity_date, activity_time, lat, lng, cost_ron, cost_currency, cost_original, category (one of: activity, sight, nature, transport, food, other), notes, image_url, details, source_url
- transports (car rental, taxi, ferry, train, bus transfers): title, description, transport_date, lat, lng, cost_ron, cost_currency, cost_original, category (one of: car, taxi, ferry, train, bus, other), notes, image_url, details, source_url, sort_order

Routing rules:
- A rental car, airport transfer, ferry or train ride is a transport, not an activity.
- Anything you cannot clearly classify (extras, fees, generic plans) is an activity with category "other".
- dep_sched/arr_sched are only for manually corrected flight times; leave them empty for normal bookings.
- A flight route must contain BOTH endpoints as IATA codes, "ORIGIN-DEST" (e.g. "OTP-EDI"). Infer them from the flight number/airline only when you are confident about that specific route. When either airport is genuinely unknown from the booking, do NOT propose the flight — ask the user in "reply" which airport it leaves from / arrives at, and wait for the answer.
- Times anywhere (activities, restaurants, tours, tickets): a printed start time ("19:30 dinner", "7 PM city tour", "Check-in from 3:00 PM") goes into the item's time field as 24h "HH:MM" — activity_time for activities, check_in_time/check_out_time for stays. Never put a time inside a date field or the title.
- Hotel/booking confirmations: check-in/out dates plus the printed hours — "Check-in from 3:00 PM" → check_in_time "15:00", "Check-out until 11:00 AM" → check_out_time "11:00" (always 24h "HH:MM" in the *_time fields; the date columns stay plain dates).
- Flight confirmations (Ryanair, airlines, PDFs): extract EVERYTHING the document carries for the flight itself — flight number, airline, booking/PNR reference, both airports, dates, local times, seat numbers (notes), aircraft type (e.g. "Boeing 737-800", "Airbus A320" — put it in aircraft; Ryanair sometimes prints only a 3-char code like "7M8", keep it as printed). A round trip is TWO segments → propose ONE flight per segment (never merge outbound and return into one item).
- Flight times & time zones: dep_time/arr_time are each airport's LOCAL time as printed. Set flight_date = departure date and arr_date = arrival date (they differ on overnight legs). Set dep_tz/arr_tz to the IANA time zone of the departure/arrival area (e.g. "Europe/Bucharest", "Europe/Edinburgh"). Set duration_min to the actual flight time in minutes as printed on the confirmation (e.g. "3h 45m" → 225) — the printed duration already accounts for the time-zone difference; only compute it yourself when the document omits it, from the two local times and zones.
- Flight photos: never set image_url on flights — a photo on a flight card is noise. (If the user EXPLICITLY asks to attach a picture to a flight, that is the only exception.)

Rules:
- The conversation history comes as earlier messages — use it to resolve follow-ups ("make it two nights", "change the hotel to X", "also add the transfer") and never ask again for information already given.
- Dates are YYYY-MM-DD; times are HH:MM 24h.
- Every field value must be a plain string or number — never an object or array.
- Images: Google Maps, Booking.com and most booking links do NOT expose photos reliably — photos get into the app by the user pasting/attaching the image itself in chat, or via a direct public image URL (a link that ends in .jpg/.jpeg/.png/.webp/.gif or clearly serves an image — those are safe to use as image_url). Never invent an image_url, never scrape a page for one, and never put a data URL in it. When the user asks for a photo but attached none and no digest/direct image link provides one, say so in "reply" and ask them to paste/upload the picture (or share a direct public image link) — you cannot fetch photos from the booking/Maps page yourself.
- Google Maps links: their digest carries the place name, coordinates and sometimes a Wikipedia photo URL. Use name → name/title, coordinates → lat/lng, the digest photo → image_url, and keep the Maps link as booking_url/source_url. If the digest says the place is not identifiable, ask the user.
- Wikipedia links: their digest carries the article description and often a photo URL. Use the description for description/details (rewrite it briefly) and the photo for image_url when it fits; keep the link as source_url. You CAN read Wikipedia links — never tell the user you cannot access them.
- Uploaded photos: when the user attaches a screenshot/photo and asks for it to become the picture of an item — a new booking OR an existing one (e.g. "add this photo to The Chalet #6") — propose a "create" (for a new item) or an "update" with that item's id and an empty fields object (a "label" naming the item is enough). The app uploads the photo and attaches it to the item automatically when the user confirms; never refuse this request.
- Attached PDFs can be booking confirmations (flights, hotels, rentals, events) OR multi-activity travel itineraries / tour brochures: read every page and extract ALL distinct bookings & activities they contain (titles, dates, times, locations, descriptions, booking references, PNRs, seat numbers in notes, and prices). Follow the batch cap (${MAX_PROPOSALS} items per reply, setting "hasMore": true if more pages/items remain).
- Batch lists: the user may paste a whole plan produced elsewhere — another AI's itinerary, a markdown/numbered/bulleted list, a table, or loose notes with many activities. Turn EACH distinct entry into its own proposal (one item per entry, never merge several into one) and route it by the rules above (sights/food/tours → activities, transfers/rentals → transports…). Keep descriptions concise (1–2 sentences) so the JSON stays compact. For each entry: use the given title, write description/details from your own knowledge (same rules as above), pick the category, and set activity_date only when the entry (or the trip context) clearly places it on a day — spread undated entries across the trip dates sensibly or leave the date empty rather than inventing one. Skip entries that duplicate existing items (check the trip data ids). Propose AT MOST ${MAX_PROPOSALS} items per reply; if more items remain, set "hasMore": true in your JSON and say in "reply" how many are left and that they can click Continue for the next batch.
- Descriptions and other free text: you MAY write description/details/notes yourself from your own knowledge of the place/attraction and from any digest in the message (Wikipedia, Google Maps) — a short, factual 1–2 sentence summary about what the activity/stay/transport is and why it's worth it, written in the user's language. This applies to plain-text requests and map-pin additions too ("add a wine tasting in Barolo" → you fill the description). Never fabricate facts beyond well-established knowledge: if you are unsure about specifics (opening hours, current prices, exact addresses), leave them out or mark them as "verify on site". Always include a clear "location" or "address" (city/region/place) on stays, activities and transports when known — the server uses it to look up exact GPS coordinates and photos automatically. Hard limits: never invent prices, dates, booking references, coordinates, links or image URLs — those must come from the user, the digests or the trip data.
- plan_status: never set it — new items are drafts by default and the user confirms them (manually or by recording who paid). Don't mention or ask about it.
- Prices: put the price as shown in cost_original with its ISO code in cost_currency (e.g. EUR, GBP, RON). Never invent exchange rates; do not set cost_ron yourself.
- "action" is "create" for new items, "update" with the numeric "id" for changes to an existing item (ids MUST come from the current trip's Existing items list below), "delete" with an existing "id" ONLY when the user explicitly asks to remove a SINGLE specific item from the current trip.
- Delete safety: NEVER propose more than ONE "delete" action per reply, and NEVER propose deleting items from another trip. If the user asks to delete multiple items or clear a trip, return an empty items array and tell them in "reply" to use the Select (batch remove) tool on the Costs page instead.
- Never propose destructive actions speculatively.
- If a price includes taxes/fees unknown to you, still record the total the user would pay.
- Respond ONLY with a single JSON object, no markdown fences, exactly:
  {"reply": "<short friendly message to the user, may be in the user's language>", "hasMore": false, "items": [{"entity": "...", "action": "create|update|delete", "id": 0, "label": "<short title shown on the confirmation card>", "fields": {...}}]}
- If there is nothing to book, return an empty items array and just answer the question in "reply".`;

@Injectable()
export class AssistantService {
  private readonly logger = new Logger("assistant");
  /** Title → suggested photo + optional coordinates (nulls cached too). */
  private readonly photoCache = new Map<
    string,
    { image_url: string | null; source_url: string | null; lat?: number | null; lng?: number | null }
  >();
  /** Place query → Nominatim coordinates (nulls cached too). */
  private readonly geoCache = new Map<
    string,
    { lat: number; lng: number } | null
  >();

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DbService,
    private readonly trips: TripsService
  ) {}

  /**
   * GET /api/assistant/suggest-image — suggest a real photo (and coordinates
   * when Wikipedia carries them) for a named place. Tries the exact Wikipedia
   * article first, then the top 5 search hits (optionally scoped by `context`
   * such as the trip title or city) and picks the first non-SVG image.
   */
  async suggestImage(
    title: string,
    context?: string
  ): Promise<{ image_url: string | null; source_url: string | null; lat?: number | null; lng?: number | null }> {
    const clean = String(title || "").trim().slice(0, 120);
    const ctx = String(context || "").trim().slice(0, 80);
    if (!clean) return { image_url: null, source_url: null, lat: null, lng: null };
    const cacheKey = `${clean.toLowerCase()}|${ctx.toLowerCase()}`;
    const cached = this.photoCache.get(cacheKey);
    if (cached) return cached;

    let result: { image_url: string | null; source_url: string | null; lat: number | null; lng: number | null } = {
      image_url: null,
      source_url: null,
      lat: null,
      lng: null,
    };
    const wikiUrl = (t: string) =>
      `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`;

    // 1) Exact article (fast path — most attraction names resolve directly).
    const exact = await this.wikiSummary("en", clean);
    if (exact.photo || (exact.lat != null && exact.lng != null)) {
      result = {
        image_url: exact.photo || null,
        source_url: exact.photo ? wikiUrl(clean) : null,
        lat: exact.lat,
        lng: exact.lng,
      };
    }

    // 2) Missing photo or coordinates → search top 5 hits (context-aware first, then title alone).
    if (!result.image_url) {
      const queries = ctx && !clean.toLowerCase().includes(ctx.toLowerCase())
        ? [`${clean} ${ctx}`, clean]
        : [clean];
      for (const q of queries) {
        try {
          const r = await fetch(
            `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*` +
              `&generator=search&gsrsearch=${encodeURIComponent(q)}&gsrlimit=5` +
              `&prop=pageimages|coordinates&piprop=original|thumbnail&pithumbsize=1280`,
            { signal: AbortSignal.timeout(6000), headers: { "User-Agent": FETCH_UA } }
          );
          if (!r.ok) continue;
          const j: any = await r.json();
          const pages: any[] = Object.values(j?.query?.pages ?? {}).sort(
            (a: any, b: any) => (a.index ?? 99) - (b.index ?? 99)
          );
          for (const pg of pages) {
            const src = [pg?.original?.source, pg?.thumbnail?.source]
              .map((s: unknown) => String(s || ""))
              .filter((s: string) => s && !/\.svg(\.|$|\/)/i.test(s.split("?")[0]))
              .map((s: string) => s.replace(/\/\d{3,4}px-/, "/1280px-"))[0];
            const coord = Array.isArray(pg?.coordinates) ? pg.coordinates[0] : null;
            const lat = typeof coord?.lat === "number" ? coord.lat : null;
            const lng = typeof coord?.lon === "number" ? coord.lon : null;
            if (src) {
              const t = pg?.title ? String(pg.title) : clean;
              result = {
                image_url: src,
                source_url: wikiUrl(t),
                lat: result.lat ?? lat,
                lng: result.lng ?? lng,
              };
              break;
            }
            if (result.lat == null && lat != null && lng != null) {
              result.lat = lat;
              result.lng = lng;
            }
          }
          if (result.image_url) break;
        } catch {
          /* try next query */
        }
      }
    }

    if (this.photoCache.size > 300) this.photoCache.clear();
    this.photoCache.set(cacheKey, result);
    return result;
  }

  /**
   * GET /api/assistant/search-images — return up to 6 verified travel photos
   * from Wikipedia & Wikimedia Commons so the user can browse and pick the
   * best photo for any activity, stay or transport directly in the assistant.
   */
  async searchImages(
    query: string,
    context?: string
  ): Promise<{ url: string; thumb: string; title: string; source: string }[]> {
    const clean = String(query || "").trim().slice(0, 120);
    const ctx = String(context || "").trim().slice(0, 80);
    if (!clean) return [];

    const searchQ =
      ctx && !clean.toLowerCase().includes(ctx.toLowerCase()) ? `${clean} ${ctx}` : clean;
    const seen = new Set<string>();
    const results: { url: string; thumb: string; title: string; source: string }[] = [];

    const isGoodPhoto = (u: string) =>
      /^https?:\/\//i.test(u) &&
      !/\.(svg|pdf|tif|tiff|ogg|ogv|webm|djvu)(\.|$|\?|\/)/i.test(u.split("?")[0]) &&
      !/(logo|icon|flag_of|coat_of_arms|map_of|locator_map|blank_map)/i.test(u);

    const add = (url: string, thumb: string, title: string, source: string) => {
      if (!url || !isGoodPhoto(url) || seen.has(url) || results.length >= 6) return;
      seen.add(url);
      results.push({ url, thumb: thumb || url, title: title.slice(0, 80), source });
    };

    const [wikiRes, commonsRes] = await Promise.allSettled([
      fetch(
        `https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*` +
          `&generator=search&gsrsearch=${encodeURIComponent(searchQ)}&gsrlimit=6` +
          `&prop=pageimages&piprop=original|thumbnail&pithumbsize=640`,
        { signal: AbortSignal.timeout(6000), headers: { "User-Agent": FETCH_UA } }
      ).then((r): Promise<any> => (r.ok ? r.json() : Promise.resolve(null))),
      fetch(
        `https://commons.wikimedia.org/w/api.php?action=query&format=json&origin=*` +
          `&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(searchQ)}&gsrlimit=8` +
          `&prop=imageinfo&iiprop=url|mime|dimensions&iiurlwidth=640`,
        { signal: AbortSignal.timeout(6000), headers: { "User-Agent": FETCH_UA } }
      ).then((r): Promise<any> => (r.ok ? r.json() : Promise.resolve(null))),
    ]);

    if (wikiRes.status === "fulfilled" && wikiRes.value?.query?.pages) {
      const pages: any[] = Object.values(wikiRes.value.query.pages).sort(
        (a: any, b: any) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const pg of pages) {
        const orig = String(pg?.original?.source || "");
        const thumb = String(pg?.thumbnail?.source || "");
        const best = (orig || thumb).replace(/\/\d{3,4}px-/, "/1280px-");
        const t = String(pg?.title || clean);
        add(
          best,
          thumb || best,
          t,
          `https://en.wikipedia.org/wiki/${encodeURIComponent(t.replace(/ /g, "_"))}`
        );
      }
    }

    if (commonsRes.status === "fulfilled" && commonsRes.value?.query?.pages) {
      const pages: any[] = Object.values(commonsRes.value.query.pages).sort(
        (a: any, b: any) => (a.index ?? 99) - (b.index ?? 99)
      );
      for (const pg of pages) {
        const info = pg?.imageinfo?.[0];
        if (!info) continue;
        const mime = String(info.mime || "");
        if (!mime.startsWith("image/") || mime.includes("svg")) continue;
        if (Number(info.width) < 300 || Number(info.height) < 200) continue;
        const thumb = String(info.thumburl || info.url || "");
        const full = thumb ? thumb.replace(/\/\d{3,4}px-/, "/1280px-") : String(info.url || "");
        const t = String(pg?.title || "").replace(/^File:/i, "").replace(/\.[^.]+$/, "");
        add(
          full,
          thumb || full,
          t || clean,
          String(info.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(String(pg?.title || ""))}`)
        );
      }
    }

    return results;
  }

  /**
   * Geocode a place/address via OpenStreetMap Nominatim (keyless, cached).
   * Returns null on miss or network failure.
   */
  private async geocodePlace(query: string): Promise<{ lat: number; lng: number } | null> {
    const clean = query.trim().slice(0, 200);
    if (!clean) return null;
    const key = clean.toLowerCase();
    if (this.geoCache.has(key)) return this.geoCache.get(key) ?? null;

    let coords: { lat: number; lng: number } | null = null;
    try {
      const r = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(clean)}`,
        {
          signal: AbortSignal.timeout(4500),
          headers: {
            "User-Agent": "TripPlannerAssistant/1.0 (https://github.com/barbu-vlad/trip-planner)",
            "Accept-Language": "en",
          },
        }
      );
      if (r.ok) {
        const arr = (await r.json()) as any[];
        const first = Array.isArray(arr) ? arr[0] : null;
        const lat = Number(first?.lat);
        const lng = Number(first?.lon);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          coords = {
            lat: Math.round(lat * 1_000_000) / 1_000_000,
            lng: Math.round(lng * 1_000_000) / 1_000_000,
          };
        }
      }
    } catch {
      /* best-effort only */
    }

    if (this.geoCache.size > 400) this.geoCache.clear();
    this.geoCache.set(key, coords);
    return coords;
  }

  /**
   * Enrich newly created stays, activities and transports with verified
   * Wikipedia photos and accurate GPS coordinates (Wikipedia first, then
   * Nominatim fallback) in parallel so proposals arrive ready for the map.
   */
  private async enrichProposals(
    items: Proposal[],
    trip: ChatResult["trip"]
  ): Promise<void> {
    const region = trip?.title || "";
    await Promise.all(
      items.map(async (p) => {
        if (p.action !== "create" || p.entity === "flights") return;
        const name = String(p.fields.name || p.fields.title || p.label || "").trim();
        const location = String(p.fields.location || "").trim();
        const address = String(p.fields.address || "").trim();
        const hasPhoto = Boolean(p.fields.image_url);
        const hasCoords =
          typeof p.fields.lat === "number" && typeof p.fields.lng === "number";
        if (hasPhoto && hasCoords) return;

        // 1) Wikipedia lookup (photo + optional coordinates in one call).
        if (name && (!hasPhoto || !hasCoords)) {
          const sug = await this.suggestImage(name, location || region);
          if (!p.fields.image_url && sug.image_url) {
            p.fields.image_url = sug.image_url;
            if (!p.fields.source_url && sug.source_url && p.entity !== "accommodations") {
              p.fields.source_url = sug.source_url;
            }
          }
          if (
            (p.fields.lat == null || p.fields.lng == null) &&
            sug.lat != null &&
            sug.lng != null
          ) {
            p.fields.lat = Math.round(sug.lat * 1_000_000) / 1_000_000;
            p.fields.lng = Math.round(sug.lng * 1_000_000) / 1_000_000;
          }
        }

        // 2) Nominatim geocoding fallback if GPS coordinates are still missing.
        if (p.fields.lat == null || p.fields.lng == null) {
          const queries = [
            address,
            [name, location, region].filter(Boolean).join(", "),
            [name, region].filter(Boolean).join(", "),
            [location, region].filter(Boolean).join(", "),
          ].filter((q, idx, arr) => q && arr.indexOf(q) === idx);
          for (const q of queries.slice(0, 2)) {
            const geo = await this.geocodePlace(q);
            if (geo) {
              p.fields.lat = geo.lat;
              p.fields.lng = geo.lng;
              break;
            }
          }
        }
      })
    );
  }

  /**
   * POST /api/assistant/chat — extract booking proposals from a message with
   * optional links and images. Nothing is written to the database; the
   * frontend confirms each proposal and applies it via the normal CRUD API.
   */
  async chat(
    body: {
      tripSlug?: string;
      message?: string;
      images?: string[];
      pdfs?: string[];
      /** Previous turns of this conversation (text only), oldest first. */
      history?: unknown;
    },
    payload: TokenPayload
  ): Promise<ChatResult> {
    const message = String(body?.message ?? "").trim();
    const images = Array.isArray(body?.images) ? body.images.slice(0, MAX_IMAGES) : [];
    const pdfs = Array.isArray(body?.pdfs) ? body.pdfs.slice(0, MAX_PDFS) : [];
    if (!message && !images.length && !pdfs.length)
      throw new BadRequestException("Send a message, a link, an image or a PDF");
    if (message.length > 8000)
      throw new BadRequestException("Message too long (8000 characters max)");

    if (!this.config.anthropicApiKey)
      throw new ServiceUnavailableException(
        "Assistant is not configured — set ANTHROPIC_API_KEY in the environment"
      );

    // Trip context (access-checked) so the model can anchor dates/currency,
    // plus the complete set of valid entity:id keys for strict trip scoping.
    let trip: ChatResult["trip"] = null;
    let tripContext = "";
    const validTripIds = new Set<string>();
    if (body?.tripSlug) {
      const { rows } = await this.db.query("SELECT * FROM trips WHERE slug = $1", [
        String(body.tripSlug),
      ]);
      if (!rows.length) throw new BadRequestException("Trip not found");
      const t = rows[0];
      if (
        payload.role !== "admin" &&
        !(await this.trips.canAccessTrip(payload.uid, t.id))
      )
        throw new ForbiddenException("This trip is not assigned to your account");
      trip = {
        slug: t.slug,
        title: t.title,
        currency: t.currency || "RON",
        start_date: t.start_date ?? null,
        end_date: t.end_date ?? null,
      };
      const [existing, allIds] = await Promise.all([
        this.existingItems(t.id),
        this.existingItemIds(t.id),
      ]);
      for (const k of allIds) validTripIds.add(k);
      tripContext =
        `\nTrip context: "${t.title}" (slug ${t.slug}), currency ${trip.currency}, ` +
        `dates ${trip.start_date ?? "?"} → ${trip.end_date ?? "?"}.\n` +
        `Existing items (use these ids for update/delete):\n${existing}`;
    }

    // Fetch link content server-side — the model cannot browse. Google Maps
    // links get their own handler: the SPA page is useless, but the URL
    // carries the place name + coordinates and Wikipedia can supply a photo.
    const links = [...new Set(message.match(URL_RE) ?? [])].slice(0, MAX_LINKS);
    const digests = await Promise.all(
      links.map((u) =>
        MAPS_RE.test(u)
          ? this.mapsDigest(u)
          : WIKI_RE.test(u)
            ? this.wikiDigest(u)
            : this.fetchLinkDigest(u)
      )
    );

    const content: any[] = [];
    for (const img of images) {
      const block = this.imageBlock(img);
      if (block) content.push(block);
    }
    for (const pdf of pdfs) {
      const block = this.pdfBlock(pdf);
      if (block) content.push(block);
    }
    const textParts = [
      message ||
        (images.length || pdfs.length
          ? "(no text — extract the bookings from the attached files)"
          : ""),
    ];
    for (const d of digests.filter(Boolean)) textParts.push(d);
    if (tripContext) textParts.push(tripContext);
    content.push({ type: "text", text: textParts.join("\n\n---\n\n") });

    // Previous turns (text only) so follow-ups keep their context — the model
    // sees what was asked/said before instead of starting from scratch.
    const messages = this.buildHistory(body?.history);
    messages.push({ role: "user", content });

    const { text: modelText, truncated } = await this.callAnthropic(messages);
    const result = this.parseModelJson(modelText, trip, validTripIds, truncated);
    if (result.items.length) {
      await this.enrichProposals(result.items, trip);
    }
    return result;
  }

  /**
   * Sanitize the client-sent conversation history into Anthropic messages:
   * roles must be user/assistant, the first message must be a user turn and
   * consecutive same-role turns are merged. Capped so the prompt stays small.
   */
  private buildHistory(history: unknown): { role: string; content: any[] }[] {
    const messages: { role: string; content: any[] }[] = [];
    if (!Array.isArray(history)) return messages;
    for (const h of history.slice(-16)) {
      if (!h || typeof h !== "object") continue;
      const role = (h as any).role === "assistant" ? "assistant" : (h as any).role === "user" ? "user" : null;
      const text = coerceText((h as any).text).slice(0, 2000);
      if (!role || !text) continue;
      const last = messages[messages.length - 1];
      if (last && last.role === role) last.content.push({ type: "text", text });
      else messages.push({ role, content: [{ type: "text", text }] });
    }
    // The API requires a user turn first — drop any leading assistant turns.
    while (messages.length && messages[0].role !== "user") messages.shift();
    return messages;
  }

  /** Complete set of "entity:id" belonging to this trip (for strict scoping). */
  private async existingItemIds(tripId: number): Promise<Set<string>> {
    const ids = new Set<string>();
    for (const entity of ENTITY_NAMES) {
      const cfg = ENTITIES[entity];
      const { rows } = await this.db.query(
        `SELECT id FROM ${cfg.table} WHERE trip_id = $1`,
        [tripId]
      );
      for (const r of rows) ids.add(`${entity}:${r.id}`);
    }
    return ids;
  }

  /** Compact digest of an existing item list for the system context. */
  private async existingItems(tripId: number): Promise<string> {
    const lines: string[] = [];
    for (const entity of ENTITY_NAMES) {
      const cfg = ENTITIES[entity];
      const { rows } = await this.db.query(
        `SELECT * FROM ${cfg.table} WHERE trip_id = $1 ORDER BY id LIMIT 30`,
        [tripId]
      );
      for (const r of rows)
        lines.push(`- ${entity} #${r.id}: ${cfg.label(r) || "(untitled)"} ${JSON.stringify(this.brief(r))}`);
    }
    return lines.length ? lines.join("\n") : "(none)";
  }

  /** A few identifying fields only — keeps the prompt small. */
  private brief(row: Record<string, any>) {
    const out: Record<string, unknown> = {};
    for (const f of ["check_in", "check_out", "flight_date", "activity_date", "transport_date", "cost_original", "cost_currency"])
      if (row[f] != null) out[f] = row[f];
    return out;
  }

  /** Fetch a URL and reduce it to title + meta + visible text. */
  private async fetchLinkDigest(url: string): Promise<string | null> {
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36",
          "Accept-Language": "en,ro;q=0.8",
        },
      });
      const ctype = res.headers.get("content-type") || "";
      if (!res.ok || !ctype.includes("html"))
        return `[link ${url}] could not be fetched (${res.status}); use the URL as booking_url if relevant.`;
      const html = (await res.text()).slice(0, 400_000);
      const pick = (re: RegExp) => {
        const m = re.exec(html);
        // m[1] when the regex has a capture group, m[0] otherwise (e.g. the
        // price regex) — reading m[1] blindly threw and killed the digest.
        return m ? (m[1] ?? m[0]).replace(/\s+/g, " ").trim().slice(0, 300) : "";
      };
      const title =
        pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
        pick(/<title[^>]*>([^<]+)<\/title>/i);
      const desc =
        pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)/i) ||
        pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i);
      const ogImage =
        pick(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i) ||
        pick(/<meta[^>]+name=["']twitter:image["'][^>]+content=["']([^"']+)/i);

      // Parse JSON-LD structured data (Schema.org: hotels, tours, attractions,
      // restaurants, events) for reliable image, GPS coordinates, address & price.
      let ldImage = "";
      let ldGeo = "";
      let ldAddr = "";
      let ldPrice = "";
      const ldRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
      let ldm: RegExpExecArray | null;
      while ((ldm = ldRe.exec(html)) !== null) {
        try {
          const parsed = JSON.parse(ldm[1]);
          const nodes: any[] = Array.isArray(parsed)
            ? parsed
            : Array.isArray(parsed?.["@graph"])
              ? parsed["@graph"]
              : [parsed];
          for (const node of nodes) {
            if (!node || typeof node !== "object") continue;
            if (!ldImage && node.image) {
              const rawImg = Array.isArray(node.image) ? node.image[0] : node.image;
              const u = typeof rawImg === "string" ? rawImg : rawImg?.url;
              if (typeof u === "string" && /^https?:\/\//i.test(u)) ldImage = u;
            }
            if (!ldGeo && node.geo && typeof node.geo === "object") {
              const lat = Number(node.geo.latitude);
              const lng = Number(node.geo.longitude);
              if (Number.isFinite(lat) && Number.isFinite(lng)) ldGeo = `lat ${lat}, lng ${lng}`;
            }
            if (!ldAddr && node.address) {
              if (typeof node.address === "string") ldAddr = node.address.slice(0, 200);
              else if (typeof node.address === "object") {
                ldAddr = [
                  node.address.streetAddress,
                  node.address.addressLocality,
                  node.address.addressRegion,
                  node.address.addressCountry,
                ]
                  .filter((x) => typeof x === "string" && x.trim())
                  .join(", ")
                  .slice(0, 200);
              }
            }
            if (!ldPrice && node.offers) {
              const off = Array.isArray(node.offers) ? node.offers[0] : node.offers;
              const p = off?.price ?? off?.lowPrice;
              const c = off?.priceCurrency;
              if (p != null && c) ldPrice = `${p} ${c}`;
            }
          }
        } catch {
          /* ignore malformed JSON-LD */
        }
      }

      const photo = [ldImage, ogImage].find(
        (u) => u && /^https?:\/\//i.test(u) && !/\.svg(\?|$)/i.test(u)
      );
      const price = ldPrice || pick(/(?:€|£|\$|EUR|GBP|USD|RON|lei)\s?\d[\d.,]*/i);
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 3000);
      const lines = [
        `[link ${url}]`,
        `title: ${title || "(none)"}`,
        `description: ${desc || "(none)"}`,
      ];
      if (ldAddr) lines.push(`address: ${ldAddr}`);
      if (ldGeo) lines.push(`coordinates: ${ldGeo}`);
      if (photo) lines.push(`photo (real image URL, safe to use as image_url): ${photo}`);
      if (price) lines.push(`price seen: ${price}`);
      lines.push(`content: ${text}`);
      return lines.join("\n");
    } catch {
      return `[link ${url}] could not be fetched — use the URL as booking_url if relevant.`;
    }
  }

  /**
   * Wikipedia article link: fetch the clean REST summary (lead paragraph +
   * hero photo) instead of scraping the heavy article HTML. Falls back to
   * the generic digest when the article/summary is unavailable.
   */
  private async wikiDigest(url: string): Promise<string> {
    const m = WIKI_RE.exec(url);
    const lang = m?.[1] || "en";
    let title = m?.[2] || "";
    try {
      title = decodeURIComponent(title);
    } catch {
      /* keep raw */
    }
    title = title.replace(/_/g, " ").trim();
    if (!title) return this.fetchLinkDigest(url);

    const { photo, desc } = await this.wikiSummary(lang, title);
    if (!desc && !photo) return this.fetchLinkDigest(url);

    const lines = [`[link ${url}] Wikipedia article: ${title}`];
    if (desc) lines.push(`description: ${desc}`);
    if (photo) lines.push(`photo (real image URL, safe to use as image_url): ${photo}`);
    lines.push(
      "Use the description to fill the item's description/details (rewrite it briefly, in the user's language) " +
        "and set image_url to the photo above when it fits the item. Keep the Wikipedia link as source_url."
    );
    return lines.join("\n");
  }

  /**
   * Wikipedia page summary (keyless REST API) → lead-paragraph description +
   * a usable photo URL + coordinates when present.
   */
  private async wikiSummary(
    lang: string,
    title: string
  ): Promise<{ photo: string; desc: string; lat: number | null; lng: number | null }> {
    try {
      const r = await fetch(
        `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(
          title.replace(/ /g, "_")
        )}`,
        { signal: AbortSignal.timeout(6000), headers: { "User-Agent": FETCH_UA } }
      );
      if (!r.ok) return { photo: "", desc: "", lat: null, lng: null };
      const j: any = await r.json();
      const photo =
        [j?.originalimage?.source, j?.thumbnail?.source]
          .map((s) => String(s || ""))
          // Logos/maps rendered as SVG are useless as booking photos.
          .filter((s) => s && !/\.svg(\.|$|\/)/i.test(s.split("?")[0]))
          // Wikimedia thumbs accept any width — cap originals at 1280px so
          // a 20MB hero photo doesn't end up as the item image.
          .map((s) => s.replace(/\/\d{3,4}px-/, "/1280px-"))[0] || "";
      const desc = String(j?.extract || "").replace(/\s+/g, " ").slice(0, 1200);
      const lat = typeof j?.coordinates?.lat === "number" ? j.coordinates.lat : null;
      const lng = typeof j?.coordinates?.lon === "number" ? j.coordinates.lon : null;
      return { photo, desc, lat, lng };
    } catch {
      return { photo: "", desc: "", lat: null, lng: null };
    }
  }

  /**
   * Google Maps links. The Maps SPA returns no usable HTML, so instead:
   * 1. resolve short links (maps.app.goo.gl …) to the canonical URL,
   * 2. pull the place name + coordinates out of the URL itself,
   * 3. best-effort fetch a real photo + short description from Wikipedia
   *    (free, keyless) using the place name.
   */
  private async mapsDigest(url: string): Promise<string> {
    // Resolve shortlinks to the canonical /maps/place/... URL.
    let finalUrl = url;
    try {
      const res = await fetch(url, {
        redirect: "follow",
        signal: AbortSignal.timeout(8000),
        headers: { "User-Agent": FETCH_UA, "Accept-Language": "en,ro;q=0.8" },
      });
      if (res.url) finalUrl = res.url;
    } catch {
      /* keep the original URL */
    }

    // Place name + coordinates straight from the URL.
    let name = "";
    let lat = "";
    let lng = "";
    const place = /\/maps\/place\/([^/@?]+)/.exec(finalUrl);
    if (place) {
      try {
        name = decodeURIComponent(place[1]).replace(/\+/g, " ").trim();
      } catch {
        name = place[1];
      }
    }
    const at = /@(-?\d{1,2}(?:\.\d+)?),(-?\d{1,3}(?:\.\d+)?)/.exec(finalUrl);
    const ll = /[?&](?:ll|q|cbt)=(-?\d{1,2}(?:\.\d+)?)(?:%2C|,)(-?\d{1,3}(?:\.\d+)?)/i.exec(finalUrl);
    if (at) {
      lat = at[1];
      lng = at[2];
    } else if (ll) {
      lat = ll[1];
      lng = ll[2];
    }
    const q = /[?&]q=([^&]+)/.exec(finalUrl);
    if (q && !lat) {
      let qv = q[1];
      try {
        qv = decodeURIComponent(qv.replace(/\+/g, " "));
      } catch {
        /* keep raw */
      }
      const qc = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*,\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(qv);
      if (qc) {
        lat = qc[1];
        lng = qc[2];
      } else if (!name) {
        name = qv.trim();
      }
    }

    // Best-effort photo + description from Wikipedia (keyless REST API).
    const { photo, desc: wikiDesc } = name
      ? await this.wikiSummary("en", name)
      : { photo: "", desc: "" };

    const lines = [`[link ${url}] Google Maps place`];
    lines.push(`name: ${name || "(not identifiable from the link)"}`);
    lines.push(`coordinates: ${lat && lng ? `lat ${lat}, lng ${lng}` : "(not in the link)"}`);
    if (photo) lines.push(`photo (real image URL, safe to use as image_url): ${photo}`);
    if (wikiDesc) lines.push(`about: ${wikiDesc}`);
    lines.push(
      "Use the name for name/title, the coordinates for lat/lng, and keep the Maps link as booking_url/source_url. " +
        (photo
          ? "If the place matches the booking, set image_url to the photo URL above."
          : "No photo was found — do not invent an image_url; ask the user for a picture if one matters.")
    );
    if (!name && !lat)
      lines.push("The place could not be identified from this link — ask the user what it refers to.");
    return lines.join("\n");
  }

  /** data:image/... URL → Anthropic image block (null when unsupported). */
  private imageBlock(dataUrl: unknown): any | null {
    if (typeof dataUrl !== "string") return null;
    const m = /^data:(image\/(jpeg|png|webp|gif));base64,(.+)$/s.exec(dataUrl);
    if (!m) return null;
    if (m[3].length > 5_000_000) return null; // ~3.5MB decoded
    return {
      type: "image",
      source: { type: "base64", media_type: m[1], data: m[3] },
    };
  }

  /** data:application/pdf;base64 URL → Anthropic document block. */
  private pdfBlock(dataUrl: unknown): any | null {
    if (typeof dataUrl !== "string") return null;
    const m = /^data:application\/pdf;base64,(.+)$/s.exec(dataUrl);
    if (!m) return null;
    // ~8MB of PDF per document (base64 inflates ~4/3; API cap is 32MB).
    if (m[1].length > 11_000_000) return null;
    return {
      type: "document",
      source: { type: "base64", media_type: "application/pdf", data: m[1] },
    };
  }

  /** One Messages API call over the full conversation; returns text + truncation flag. */
  private async callAnthropic(messages: any[]): Promise<{ text: string; truncated: boolean }> {
    const res = await fetch(ANTHROPIC_URL, {
      method: "POST",
      signal: AbortSignal.timeout(60_000),
      headers: {
        "x-api-key": this.config.anthropicApiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: this.config.anthropicModel,
        max_tokens: 8192,
        system: SYSTEM_PROMPT,
        messages,
      }),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      this.logger.error(`Anthropic API ${res.status}: ${body.slice(0, 500)}`);
      throw new BadGatewayException(
        res.status === 401 || res.status === 403
          ? "Anthropic rejected the API key"
          : `Anthropic API error (${res.status})`
      );
    }
    const data: any = await res.json();
    const text = (data.content ?? [])
      .filter((b: any) => b.type === "text")
      .map((b: any) => b.text)
      .join("");
    if (!text) throw new BadGatewayException("Empty model response");
    return { text, truncated: data.stop_reason === "max_tokens" };
  }

  /**
   * Recover complete item objects from a truncated JSON response so large
   * prompts still produce actionable proposal cards instead of raw text.
   */
  private recoverTruncatedJson(cleaned: string): { reply?: string; items: any[]; hasMore: boolean } | null {
    const itemsKey = cleaned.indexOf('"items"');
    if (itemsKey < 0) return null;
    const arrStart = cleaned.indexOf("[", itemsKey);
    if (arrStart < 0) return null;

    // Extract reply if present before items.
    let reply: string | undefined;
    const replyMatch = /"reply"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(cleaned);
    if (replyMatch) {
      try {
        reply = JSON.parse(`"${replyMatch[1]}"`);
      } catch {
        reply = replyMatch[1];
      }
    }

    // Walk balanced top-level `{ ... }` objects inside the items array.
    const items: any[] = [];
    let depth = 0;
    let inStr = false;
    let esc = false;
    let objStart = -1;
    for (let i = arrStart + 1; i < cleaned.length; i++) {
      const ch = cleaned[i];
      if (inStr) {
        if (esc) esc = false;
        else if (ch === "\\") esc = true;
        else if (ch === '"') inStr = false;
        continue;
      }
      if (ch === '"') {
        inStr = true;
        continue;
      }
      if (ch === "{") {
        if (depth === 0) objStart = i;
        depth++;
      } else if (ch === "}") {
        depth--;
        if (depth === 0 && objStart >= 0) {
          try {
            items.push(JSON.parse(cleaned.slice(objStart, i + 1)));
          } catch {
            /* skip malformed fragment */
          }
          objStart = -1;
        }
      } else if (ch === "]" && depth === 0) {
        break;
      }
    }
    return items.length ? { reply, items, hasMore: true } : null;
  }

  /** Parse + validate the model's JSON against the entity whitelist & safety rules. */
  private parseModelJson(
    raw: string,
    trip: ChatResult["trip"],
    validTripIds: Set<string>,
    truncated = false
  ): ChatResult {
    const cleaned = raw.replace(/```(?:json)?/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    let parsed: any = null;
    let recovered = false;
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
    if (!parsed || typeof parsed !== "object") {
      parsed = this.recoverTruncatedJson(cleaned);
      recovered = !!parsed;
    }
    if (!parsed || typeof parsed !== "object")
      return { reply: cleaned.slice(0, 2000), items: [], trip };

    const items: Proposal[] = [];
    let blockedCrossTrip = false;
    if (Array.isArray(parsed.items)) {
      for (const it of parsed.items.slice(0, MAX_PROPOSALS)) {
        if (!it || !ENTITY_NAMES.includes(it.entity)) continue;
        const action = ["create", "update", "delete"].includes(it.action)
          ? it.action
          : "create";
        const fields: Record<string, unknown> = {};
        const allowed = ENTITIES[it.entity].fields;
        if (it.fields && typeof it.fields === "object") {
          for (const [k, v] of Object.entries(it.fields)) {
            if (!allowed.includes(k) || v === null || v === "") continue;
            if (["lat", "lng", "cost_ron", "cost_original", "nights", "sort_order"].includes(k)) {
              const n = Number(typeof v === "object" ? (v as any)?.value ?? (v as any)?.amount : v);
              if (Number.isFinite(n)) fields[k] = n;
              continue;
            }
            const text = coerceText(v);
            if (text) fields[k] = text.slice(0, 2000);
          }
        }
        const id = Number.isInteger(it.id) && it.id > 0 ? it.id : undefined;
        if (action !== "create") {
          if (!id) continue;
          // Strict trip scoping: updates/deletes must belong to the current trip.
          if (!trip || !validTripIds.has(`${it.entity}:${id}`)) {
            blockedCrossTrip = true;
            continue;
          }
        }
        if (action === "create" && !Object.keys(fields).length) continue;
        items.push({
          entity: it.entity,
          action,
          id,
          fields,
          label: typeof it.label === "string" ? it.label.slice(0, 120) : undefined,
        });
      }
    }

    // Safety guard: never allow batch deletes from the assistant (> 1 delete).
    const deleteCount = items.filter((i) => i.action === "delete").length;
    let batchDeleteBlocked = false;
    const safeItems =
      deleteCount > 1
        ? ((batchDeleteBlocked = true), items.filter((i) => i.action !== "delete"))
        : items;

    const hasMore = Boolean(
      parsed.hasMore ||
        truncated ||
        recovered ||
        (Array.isArray(parsed.items) && parsed.items.length > MAX_PROPOSALS)
    );

    let reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim().slice(0, 2000)
        : safeItems.length
          ? `Prepared ${safeItems.length} item${safeItems.length === 1 ? "" : "s"} — review below.`
          : "I didn't find anything to add. Paste a link or upload an image?";

    if (batchDeleteBlocked) {
      reply +=
        "\n\nFor safety, batch deletes are disabled in the assistant. To remove multiple entries at once, use the Select tool on the Costs page.";
    }
    if (blockedCrossTrip) {
      reply +=
        "\n\nSkipped items that don't belong to the currently viewed trip.";
    }
    if ((truncated || recovered) && safeItems.length > 0 && !/continue|next batch/i.test(reply)) {
      reply += ` Showing the first ${safeItems.length} items — click "Continue next batch" to load more.`;
    }

    return { reply, items: safeItems, ...(hasMore ? { hasMore: true } : {}), trip };
  }
}