import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { AdminGuard, TripGuard, TripId } from "../auth/auth.guards";
import { AuthService } from "../auth/auth.service";
import { TripsService } from "./trips.service";
import { AuditService } from "../audit/audit.service";
import { DbService } from "../db/db.service";
import { RatesService } from "../rates/rates.service";

/**
 * Trip endpoints (private) — the equivalents of the original tripsRouter.
 * Content CRUD lives in the costs module under /api/trips/:slug/*.
 *
 * Access model: trips are not public. The list endpoint returns only the
 * trips the caller may see — all trips for an admin, just the assigned ones
 * for an active member, and an empty list for anonymous visitors.
 */
@Controller("trips")
export class TripsController {
  constructor(
    private readonly trips: TripsService,
    private readonly auth: AuthService
  ) {}

  @Get()
  async list(@Req() req: Request) {
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) return []; // anonymous: no trips visible
    return this.trips.listFor(payload);
  }

  @Get(":slug")
  async detail(@Req() req: Request, @Param("slug") slug: string) {
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Sign in to view trips");
    const trip = await this.trips.getBySlug(slug, payload);
    return trip;
  }
}

/**
 * Cost summary + per-person split for one trip (GET /api/trips/:slug/summary).
 * Guarded like the other trip-content routes.
 */
@Controller("trips/:slug")
@UseGuards(TripGuard)
export class TripSummaryController {
  constructor(private readonly trips: TripsService) {}

  @Get("summary")
  summary(@TripId() tripId: number) {
    return this.trips.summary(tripId);
  }
}

// ---------------- Admin: users / trips / audit ----------------

const TRIP_FIELDS = [
  "slug",
  "title",
  "subtitle",
  "start_date",
  "end_date",
  "logo_url",
  "flight_ref",
  "transport",
  "flag",
  "currency",
];

@Controller("admin")
@UseGuards(AdminGuard)
export class AdminController {
  constructor(
    private readonly db: DbService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly trips: TripsService,
    private readonly rates: RatesService
  ) {}

  @Get("users")
  async users() {
    const { rows } = await this.db.query("SELECT * FROM users ORDER BY status, full_name");
    const users = [];
    for (const u of rows) users.push(await this.auth.publicUser(u));
    return users;
  }

  @Post("users/:id/approve")
  async approve(@Param("id") id: string, @Req() req: Request) {
    const { rows } = await this.db.query(
      "UPDATE users SET status = 'active' WHERE id = $1 RETURNING *",
      [id]
    );
    if (!rows.length) throw new NotFoundException("User not found");
    const u = rows[0];

    // If the user signed up via a trip invite link, automatically assign them
    // to that trip with the link's permission role and clear the pending invite.
    let assignedSummary = "";
    if (u.invited_trip_id) {
      const role = u.invited_role === "editor" ? "editor" : "viewer";
      const { rows: tripRows } = await this.db.query(
        "SELECT id, title FROM trips WHERE id = $1",
        [u.invited_trip_id]
      );
      if (tripRows.length) {
        await this.db.query(
          `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)
           ON CONFLICT (trip_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
          [u.invited_trip_id, u.id, role]
        );
        assignedSummary = ` and auto-assigned to "${tripRows[0].title}" as ${role}`;
      }
      await this.db.query(
        "UPDATE users SET invited_trip_id = NULL, invited_role = NULL WHERE id = $1",
        [u.id]
      );
    }

    await this.audit.log((req as any).user, {
      action: "approve",
      entity: "user",
      entityId: u.id,
      tripId: u.invited_trip_id ?? undefined,
      summary: `Activated account ${u.full_name} (@${u.username})${assignedSummary}`,
    });
    return { user: await this.auth.publicUser(u) };
  }

  @Post("users/:id/disable")
  async disable(@Param("id") id: string, @Req() req: Request) {
    const { rows } = await this.db.query(
      "UPDATE users SET status = 'disabled' WHERE id = $1 AND role <> 'admin' RETURNING *",
      [id]
    );
    if (!rows.length)
      throw new NotFoundException("User not found (admins can't be disabled)");
    await this.audit.log((req as any).user, {
      action: "disable",
      entity: "user",
      entityId: rows[0].id,
      summary: `Disabled account ${rows[0].full_name} (@${rows[0].username})`,
    });
    return { user: await this.auth.publicUser(rows[0]) };
  }

  @Delete("users/:id")
  async removeUser(@Param("id") id: string, @Req() req: Request) {
    const { rows: del } = await this.db.query(
      "SELECT full_name, username FROM users WHERE id = $1 AND role <> 'admin'",
      [id]
    );
    const { rowCount } = await this.db.query(
      "DELETE FROM users WHERE id = $1 AND role <> 'admin'",
      [id]
    );
    if (!rowCount) throw new NotFoundException("User not found (admins can't be deleted)");
    await this.audit.log((req as any).user, {
      action: "delete",
      entity: "user",
      entityId: id,
      summary: `Deleted account ${del[0]?.full_name} (@${del[0]?.username})`,
    });
    return { ok: true };
  }

  /**
   * Replace a user's trip memberships: PUT { memberships: [{ tripId, role }] }
   * role is 'viewer' or 'editor'. Pass an empty array to unassign everywhere.
   */
  @Put("users/:id/memberships")
  async memberships(@Param("id") id: string, @Body() body: any, @Req() req: Request) {
    const userId = Number(id);
    const list = Array.isArray(body?.memberships) ? body.memberships : null;
    if (!list) throw new BadRequestException("memberships array required");
    const { rows: userRows } = await this.db.query("SELECT id FROM users WHERE id = $1", [userId]);
    if (!userRows.length) throw new NotFoundException("User not found");

    await this.db.query("DELETE FROM trip_members WHERE user_id = $1", [userId]);
    for (const m of list) {
      const tripId = Number(m.tripId);
      const role = m.role === "editor" ? "editor" : "viewer";
      const { rows: trip } = await this.db.query("SELECT id FROM trips WHERE id = $1", [tripId]);
      if (!trip.length) continue;
      await this.db.query(
        `INSERT INTO trip_members (trip_id, user_id, role) VALUES ($1, $2, $3)
         ON CONFLICT (trip_id, user_id) DO UPDATE SET role = EXCLUDED.role`,
        [tripId, userId, role]
      );
    }
    const { rows } = await this.db.query("SELECT * FROM users WHERE id = $1", [userId]);
    await this.audit.log((req as any).user, {
      action: "assign",
      entity: "user",
      entityId: userId,
      summary:
        list.length === 0
          ? `Removed all trip assignments from ${rows[0].full_name} (@${rows[0].username})`
          : `Assigned ${rows[0].full_name} (@${rows[0].username}) to ` +
            list
              .map((m) => `trip #${m.tripId} as ${m.role === "editor" ? "editor" : "viewer"}`)
              .join(", "),
    });
    return { user: await this.auth.publicUser(rows[0]) };
  }

  // ---------------- Admin: trips ----------------

  @Post("trips")
  async createTrip(@Body() body: any, @Req() req: Request) {
    const data = this.tripPayload(body || {});
    if (!data.slug || !data.title)
      throw new BadRequestException("slug and title are required");
    data.slug = String(data.slug)
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      .replace(/^-+|-+$/g, "");
    if (!data.slug) throw new BadRequestException("Invalid slug");
    if (data.participants !== undefined) data.participants = Number(data.participants) || null;
    const cols = Object.keys(data);
    const vals = cols.map((c) => data[c]);
    const { rows } = await this.db.query(
      `INSERT INTO trips (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`,
      vals
    );
    await this.audit.log((req as any).user, {
      action: "create",
      entity: "trip",
      entityId: rows[0].id,
      tripId: rows[0].id,
      summary: `Created trip "${rows[0].title}" (/${rows[0].slug})`,
    });
    return rows[0];
  }

  @Put("trips/:id")
  async updateTrip(@Param("id") id: string, @Body() body: any, @Req() req: Request) {
    const { rows: beforeRows } = await this.db.query("SELECT * FROM trips WHERE id = $1", [id]);
    if (!beforeRows.length) throw new NotFoundException("Trip not found");
    const before = beforeRows[0];
    const data = this.tripPayload(body || {});
    const cols = Object.keys(data);
    if (!cols.length) throw new BadRequestException("No fields to update");
    if (data.participants !== undefined) data.participants = Number(data.participants) || null;
    const set = cols.map((c, i) => `${c} = $${i + 1}`).join(",");
    const vals = cols.map((c) => data[c]);
    const { rows } = await this.db.query(
      `UPDATE trips SET ${set} WHERE id = $${cols.length + 1} RETURNING *`,
      [...vals, id]
    );
    if (!rows.length) throw new NotFoundException("Trip not found");

    // Currency change: re-express every stored cost in the new trip currency.
    let recalculated = 0;
    if (data.currency && data.currency !== before.currency) {
      const rates = await this.rates.getRatesMap();
      const oldRate = rates[before.currency];
      const newRate = rates[data.currency];
      if (!oldRate || !newRate) {
        throw new BadRequestException(
          `No exchange rates cached for ${before.currency} or ${data.currency} — refresh rates first`
        );
      }
      const factor = oldRate / newRate;
      for (const t of ["accommodations", "flights", "transports", "activities"]) {
        const { rowCount } = await this.db.query(
          `UPDATE ${t} SET cost_ron = ROUND(cost_ron * $1, 2) WHERE trip_id = $2`,
          [factor, rows[0].id]
        );
        recalculated += rowCount ?? 0;
      }
    }

    await this.audit.log((req as any).user, {
      action: "update",
      entity: "trip",
      entityId: rows[0].id,
      tripId: rows[0].id,
      summary:
        `Updated trip "${rows[0].title}" (/${rows[0].slug})` +
        (data.currency && data.currency !== before.currency
          ? ` — currency ${before.currency} → ${data.currency} (${recalculated} costs converted)`
          : ""),
    });
    return rows[0];
  }

  // ---------------- Admin: audit log ----------------

  /** GET /api/admin/audit — newest first; optional ?username= filter. */
  @Get("audit")
  async auditLog(@Query("limit") limitRaw: string, @Query("username") username?: string) {
    const limit = Math.min(Number(limitRaw) || 500, 2000);
    const params: unknown[] = [];
    let where = "";
    if (username) {
      params.push(String(username));
      where = "WHERE username = $1";
    }
    const { rows } = await this.db.query(
      `SELECT * FROM audit_log ${where} ORDER BY created_at DESC, id DESC LIMIT ${limit}`,
      params
    );
    return rows;
  }

  private tripPayload(body: Record<string, any>) {
    const out: Record<string, any> = {};
    for (const f of TRIP_FIELDS) if (body[f] !== undefined) out[f] = body[f];
    return out;
  }
}

