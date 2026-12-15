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
  trip: { slug: string; title: string; currency: string; start_date: string | null; end_date: string | null } | null;
}

const ENTITY_NAMES = Object.keys(ENTITIES) as Proposal["entity"][];
const URL_RE = /https?:\/\/[^\s<>"')\]]+/gi;
const MAX_LINKS = 3;
const MAX_IMAGES = 4;
const ANTHROPIC_URL = "https://api.anthropic.com/v1/messages";

const SYSTEM_PROMPT = `You are the booking assistant inside a trip-planner app. The user pastes links (Booking.com, airlines, activity sites), screenshots or plain text, and you extract structured bookings.

You may propose items for exactly these entities and fields (only include fields you are confident about; omit the rest):
- accommodations: name, location, address, lat, lng, check_in, check_out, nights, cost_ron, cost_currency, cost_original, booking_url, notes, sort_order, image_url, details
- flights: code, airline, booking_ref, route ("OTP-LHR"), flight_date, dep_time ("14:35"), arr_time, cost_ron, cost_currency, cost_original, notes, sort_order
- activities: title, description, activity_date, lat, lng, cost_ron, cost_currency, cost_original, category (activity|nature|food|sightseeing|transport), notes, image_url, details, source_url
- transports: title, description, transport_date, lat, lng, cost_ron, cost_currency, cost_original, category, notes, image_url, details, source_url, sort_order

Rules:
- Dates are YYYY-MM-DD; times are HH:MM 24h.
- Prices: put the price as shown in cost_original with its ISO code in cost_currency (e.g. EUR, GBP, RON). Never invent exchange rates; do not set cost_ron yourself.
- "action" is "create" for new items, "update" with the numeric "id" for changes to an existing item (ids come from the trip data below), "delete" with an existing "id" only when the user clearly asks to remove something.
- Never propose destructive actions speculatively.
- If a price includes taxes/fees unknown to you, still record the total the user would pay.
- Respond ONLY with a single JSON object, no markdown fences, exactly:
  {"reply": "<short friendly message to the user, may be in the user's language>", "items": [{"entity": "...", "action": "create|update|delete", "id": 0, "label": "<short title shown on the confirmation card>", "fields": {...}}]}
- If there is nothing to book, return an empty items array and just answer the question in "reply".`;

@Injectable()
export class AssistantService {
  private readonly logger = new Logger("assistant");

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DbService,
    private readonly trips: TripsService
  ) {}

  /**
   * POST /api/assistant/chat — extract booking proposals from a message with
   * optional links and images. Nothing is written to the database; the
   * frontend confirms each proposal and applies it via the normal CRUD API.
   */
  async chat(
    body: { tripSlug?: string; message?: string; images?: string[] },
    payload: TokenPayload
  ): Promise<ChatResult> {
    const message = String(body?.message ?? "").trim();
    const images = Array.isArray(body?.images) ? body.images.slice(0, MAX_IMAGES) : [];
    if (!message && !images.length)
      throw new BadRequestException("Send a message, a link or an image");
    if (message.length > 8000)
      throw new BadRequestException("Message too long (8000 characters max)");

    if (!this.config.anthropicApiKey)
      throw new ServiceUnavailableException(
        "Assistant is not configured — set ANTHROPIC_API_KEY in the environment"
      );

    // Trip context (access-checked) so the model can anchor dates/currency.
    let trip: ChatResult["trip"] = null;
    let tripContext = "";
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
      const existing = await this.existingItems(t.id);
      tripContext =
        `\nTrip context: "${t.title}" (slug ${t.slug}), currency ${trip.currency}, ` +
        `dates ${trip.start_date ?? "?"} → ${trip.end_date ?? "?"}.\n` +
        `Existing items (use these ids for update/delete):\n${existing}`;
    }

    // Fetch link content server-side — the model cannot browse.
    const links = [...new Set(message.match(URL_RE) ?? [])].slice(0, MAX_LINKS);
    const digests = await Promise.all(links.map((u) => this.fetchLinkDigest(u)));

    const content: any[] = [];
    for (const img of images) {
      const block = this.imageBlock(img);
      if (block) content.push(block);
    }
    const textParts = [message || "(no text — look at the images)"];
    for (const d of digests.filter(Boolean)) textParts.push(d);
    if (tripContext) textParts.push(tripContext);
    content.push({ type: "text", text: textParts.join("\n\n---\n\n") });

    const model = await this.callAnthropic(content);
    return this.parseModelJson(model, trip);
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
        return m ? m[1].replace(/\s+/g, " ").trim().slice(0, 300) : "";
      };
      const title =
        pick(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)/i) ||
        pick(/<title[^>]*>([^<]+)<\/title>/i);
      const desc =
        pick(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)/i) ||
        pick(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)/i);
      const price = pick(/(?:€|£|\$|EUR|GBP|USD|RON|lei)\s?\d[\d.,]*/i);
      const text = html
        .replace(/<script[\s\S]*?<\/script>/gi, " ")
        .replace(/<style[\s\S]*?<\/style>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .slice(0, 3000);
      return `[link ${url}]\ntitle: ${title || "(none)"}\ndescription: ${desc || "(none)"}${
        price ? `\nprice seen: ${price}` : ""
      }\ncontent: ${text}`;
    } catch {
      return `[link ${url}] could not be fetched — use the URL as booking_url if relevant.`;
    }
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

  /** One Messages API call; returns the assistant text. */
  private async callAnthropic(content: any[]): Promise<string> {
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
        max_tokens: 2000,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content }],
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
    return text;
  }

  /** Parse + validate the model's JSON against the entity whitelist. */
  private parseModelJson(raw: string, trip: ChatResult["trip"]): ChatResult {
    const cleaned = raw.replace(/```(?:json)?/g, "").trim();
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    let parsed: any = null;
    if (start >= 0 && end > start) {
      try {
        parsed = JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        parsed = null;
      }
    }
    if (!parsed || typeof parsed !== "object")
      return { reply: cleaned.slice(0, 2000), items: [], trip };

    const items: Proposal[] = [];
    if (Array.isArray(parsed.items)) {
      for (const it of parsed.items.slice(0, 10)) {
        if (!it || !ENTITY_NAMES.includes(it.entity)) continue;
        const action = ["create", "update", "delete"].includes(it.action)
          ? it.action
          : "create";
        const fields: Record<string, unknown> = {};
        const allowed = ENTITIES[it.entity].fields;
        if (it.fields && typeof it.fields === "object") {
          for (const [k, v] of Object.entries(it.fields)) {
            if (!allowed.includes(k) || v === null || v === "") continue;
            fields[k] = ["lat", "lng", "cost_ron", "cost_original", "nights", "sort_order"].includes(k)
              ? Number(v)
              : String(v).slice(0, 2000);
          }
        }
        const id = Number.isInteger(it.id) && it.id > 0 ? it.id : undefined;
        if (action !== "create" && !id) continue;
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
    const reply =
      typeof parsed.reply === "string" && parsed.reply.trim()
        ? parsed.reply.trim().slice(0, 2000)
        : items.length
          ? `Found ${items.length} item${items.length === 1 ? "" : "s"} — review below.`
          : "I didn't find anything to add. Paste a link or upload an image?";
    return { reply, items, trip };
  }
}