import { Injectable, Logger } from "@nestjs/common";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { Request, Response } from "express";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";
import { TripsService } from "../trips/trips.service";
import { CostsService } from "../costs/costs.service";
import { ENTITIES, singularEntity } from "../costs/entities.config";

/**
 * MCP server (Model Context Protocol) for ChatGPT / Claude connectors.
 *
 * Mounted as a raw POST /api/mcp route (see main.ts) using the SDK's
 * Streamable HTTP transport in STATELESS mode (no session id, JSON
 * responses), which is all the ChatGPT/Claude connectors need.
 *
 * Auth: a single static bearer token (MCP_TOKEN env). The token belongs to
 * the app owner and therefore carries full access — keep it secret and
 * rotate it via env when in doubt. When MCP_TOKEN is empty the endpoint
 * answers 503 (MCP disabled).
 *
 * Tools (all trip-scoped by slug):
 *   list_trips, get_trip, get_trip_summary,
 *   list_items, create_item, update_item, delete_item
 */
@Injectable()
export class McpService {
  private readonly logger = new Logger("mcp");

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DbService,
    private readonly trips: TripsService,
    private readonly costs: CostsService
  ) {}

  /** True when a token is configured and matches the bearer header. */
  private authorized(req: Request): boolean {
    const token = this.config.mcpToken;
    if (!token) return false;
    const header = String(req.headers.authorization || "");
    const m = /^Bearer\s+(.+)$/i.exec(header);
    return !!m && m[1].trim() === token;
  }

  /** Raw express handler for POST /api/mcp (registered before body parsers). */
  async handle(req: Request, res: Response) {
    if (!this.config.mcpToken) {
      res
        .status(503)
        .json({ error: "MCP is not configured — set MCP_TOKEN in the environment" });
      return;
    }
    if (!this.authorized(req)) {
      res.status(401).json({ error: "Invalid MCP token" });
      return;
    }
    try {
      // Stateless: a fresh server+transport pair per request, JSON responses.
      const transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      });
      res.on("close", () => transport.close());
      const server = this.buildServer();
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch (e: any) {
      this.logger.error(`MCP request failed: ${e?.message || e}`);
      if (!res.headersSent) res.status(500).json({ error: "MCP error" });
    }
  }

  /** Resolve a trip slug → row; throws MCP tool error when missing. */
  private async tripBySlug(slug: string) {
    const { rows } = await this.db.query("SELECT * FROM trips WHERE slug = $1", [slug]);
    if (!rows.length) throw new Error(`Trip "${slug}" not found`);
    return rows[0];
  }

  private staticEntity(entity: string) {
    const cfg = ENTITIES[entity];
    if (!cfg)
      throw new Error(
        `Unknown entity "${entity}" — use one of: ${Object.keys(ENTITIES).join(", ")}`
      );
    return cfg;
  }

  private text(value: unknown) {
    return {
      content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
    };
  }

  /** Build a fresh McpServer with all tools registered. */
  private buildServer(): McpServer {
    const server = new McpServer({ name: "trip-planner", version: "1.0.0" });

    server.registerTool(
      "list_trips",
      {
        description:
          "List all trips with slug, title, dates and currency. Use the slug in every other tool.",
        inputSchema: {},
      },
      async () => {
        const { rows } = await this.db.query(
          "SELECT id, slug, title, subtitle, start_date, end_date, currency FROM trips ORDER BY start_date NULLS LAST, id"
        );
        return this.text(rows);
      }
    );

    server.registerTool(
      "get_trip",
      {
        description: "One trip by slug, with counts of its bookings/items.",
        inputSchema: { slug: z.string().describe("Trip slug, e.g. \"scotland\"") },
      },
      async ({ slug }) => {
        const trip = await this.tripBySlug(slug);
        const counts: Record<string, number> = {};
        for (const entity of Object.keys(ENTITIES)) {
          const { rows } = await this.db.query(
            `SELECT COUNT(*)::int AS c FROM ${ENTITIES[entity].table} WHERE trip_id = $1`,
            [trip.id]
          );
          counts[entity] = rows[0].c;
        }
        return this.text({ trip, counts });
      }
    );

    server.registerTool(
      "get_trip_summary",
      {
        description:
          "Cost totals per category (accommodations, flights, transports, activities) and the per-person split for a trip.",
        inputSchema: { slug: z.string() },
      },
      async ({ slug }) => {
        const trip = await this.tripBySlug(slug);
        return this.text(await this.trips.summary(trip.id));
      }
    );

    server.registerTool(
      "list_items",
      {
        description:
          "List the bookings of a trip. entity: accommodations | flights | activities | transports.",
        inputSchema: {
          slug: z.string(),
          entity: z.enum(["accommodations", "flights", "activities", "transports"]),
        },
      },
      async ({ slug, entity }) => {
        const trip = await this.tripBySlug(slug);
        return this.text(await this.costs.list(this.staticEntity(entity), trip.id));
      }
    );

    server.registerTool(
      "create_item",
      {
        description:
          "Create a booking/item on a trip. Only pass the fields you know. " +
          "accommodations: name*, location, address, lat, lng, check_in, check_out, nights, cost_ron, cost_currency, cost_original, booking_url, notes, sort_order, image_url, details. " +
          "flights: code, airline, booking_ref, route, flight_date, dep_time, arr_time, cost_ron, cost_currency, cost_original, notes, sort_order, image_url. " +
          "activities: title*, description, activity_date, lat, lng, cost_ron, cost_currency, cost_original, category (activity|sight|nature|transport|food|other — extras/fees/tickets go here, usually \"other\"), notes, image_url, details, source_url. " +
          "transports: title*, description, transport_date, lat, lng, cost_ron, cost_currency, cost_original, category (car|taxi|ferry|train|bus|other), notes, image_url, details, source_url, sort_order. " +
          "Car rentals/taxis/ferries/trains are transports; everything unclassifiable is an activity. " +
          "Dates are YYYY-MM-DD. cost_ron is the amount in the trip currency; also record cost_original + cost_currency when the price was in another currency.",
        inputSchema: {
          slug: z.string(),
          entity: z.enum(["accommodations", "flights", "activities", "transports"]),
          item: z.record(z.string(), z.unknown()).describe("Field name → value map"),
        },
      },
      async ({ slug, entity, item }) => {
        const trip = await this.tripBySlug(slug);
        const cfg = this.staticEntity(entity);
        const row = await this.costs.create(cfg, trip.id, item ?? {}, null);
        return this.text({
          created: `${singularEntity(entity)} #${row.id}`,
          row,
        });
      }
    );

    server.registerTool(
      "update_item",
      {
        description:
          "Update fields of an existing booking/item (id from list_items). Same fields as create_item.",
        inputSchema: {
          slug: z.string(),
          entity: z.enum(["accommodations", "flights", "activities", "transports"]),
          id: z.number().int(),
          item: z.record(z.string(), z.unknown()),
        },
      },
      async ({ slug, entity, id, item }) => {
        const trip = await this.tripBySlug(slug);
        const cfg = this.staticEntity(entity);
        const row = await this.costs.update(cfg, trip.id, String(id), item ?? {}, null);
        return this.text(row);
      }
    );

    server.registerTool(
      "delete_item",
      {
        description: "Delete a booking/item by id (id from list_items). Irreversible.",
        inputSchema: {
          slug: z.string(),
          entity: z.enum(["accommodations", "flights", "activities", "transports"]),
          id: z.number().int(),
        },
      },
      async ({ slug, entity, id }) => {
        const trip = await this.tripBySlug(slug);
        const cfg = this.staticEntity(entity);
        await this.costs.remove(cfg, trip.id, String(id), null);
        return this.text({ ok: true });
      }
    );

    return server;
  }
}

