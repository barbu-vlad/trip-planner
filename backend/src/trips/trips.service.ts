import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import { DbService } from "../db/db.service";
import type { TokenPayload } from "../auth/auth.service";

/**
 * Trip queries: private listing, detail, and the cost summary with the
 * per-person split (assigned costs charged directly; unassigned items go
 * into a shared pool split evenly). Ported 1:1 from the original
 * routes/trips.js + the /summary handler in index.js.
 */
@Injectable()
export class TripsService {
  constructor(private readonly db: DbService) {}

  /** Trips visible to the caller: admin → all, member → assigned. */
  async listFor(payload: TokenPayload) {
    let rows;
    if (payload.role === "admin") {
      ({ rows } = await this.db.query("SELECT * FROM trips ORDER BY start_date NULLS LAST, id"));
    } else {
      ({ rows } = await this.db.query(
        `SELECT DISTINCT t.* FROM trips t
         JOIN trip_members tm ON tm.trip_id = t.id
         JOIN users u ON u.id = tm.user_id
         WHERE tm.user_id = $1 AND u.status = 'active'
         ORDER BY t.start_date NULLS LAST, t.id`,
        [payload.uid]
      ));
    }
    return this.withAssignedUsers(rows);
  }

  /** One trip by slug, access-checked; throws 401/403/404 like the original. */
  async getBySlug(slug: string, payload: TokenPayload | null) {
    if (!payload) throw new UnauthorizedException("Sign in to view trips");
    const { rows } = await this.db.query("SELECT * FROM trips WHERE slug = $1", [slug]);
    if (!rows.length) throw new NotFoundException("Trip not found");
    if (payload.role !== "admin" && !(await this.canAccessTrip(payload.uid, rows[0].id))) {
      throw new ForbiddenException("This trip is not assigned to your account");
    }
    const [trip] = await this.withAssignedUsers(rows);
    return trip;
  }

  /** True when `uid` (active user) has any membership on tripId. */
  async canAccessTrip(uid: number, tripId: number) {
    const { rows } = await this.db.query(
      `SELECT 1 FROM trip_members tm JOIN users u ON u.id = tm.user_id
       WHERE tm.trip_id = $1 AND tm.user_id = $2 AND u.status = 'active'`,
      [tripId, uid]
    );
    return rows.length > 0;
  }

  /** Active users assigned to the given trips: Map<tripId, users[]>. */
  private async assignedUsersFor(tripIds: number[]) {
    if (!tripIds.length) return new Map<number, any[]>();
    const { rows } = await this.db.query(
      `SELECT tm.trip_id, u.id, u.full_name, u.avatar_url, tm.role
       FROM trip_members tm JOIN users u ON u.id = tm.user_id
       WHERE u.status = 'active' AND tm.trip_id = ANY($1)
       ORDER BY u.full_name`,
      [tripIds]
    );
    const map = new Map<number, any[]>();
    for (const r of rows) {
      if (!map.has(r.trip_id)) map.set(r.trip_id, []);
      map.get(r.trip_id).push({
        id: r.id,
        fullName: r.full_name,
        avatarUrl: r.avatar_url,
        role: r.role,
      });
    }
    return map;
  }

  /** Attach assigned_users (admin-assigned, active members) to trip rows. */
  async withAssignedUsers(trips: Record<string, any>[]) {
    const map = await this.assignedUsersFor(trips.map((t) => t.id));
    return trips.map((t) => ({ ...t, assigned_users: map.get(t.id) ?? [] }));
  }

  /**
   * GET /api/trips/:slug/summary — totals per entity, participant count and
   * the unified per-person split.
   */
  async summary(tripId: number) {
    const { rows } = await this.db.query(
      `
      SELECT
        (SELECT COALESCE(SUM(cost_ron),0) FROM accommodations WHERE trip_id = $1) AS accommodations_ron,
        (SELECT COALESCE(SUM(cost_ron),0) FROM flights WHERE trip_id = $1)        AS flights_ron,
        (SELECT COALESCE(SUM(cost_ron),0) FROM transports WHERE trip_id = $1)     AS transports_ron,
        (SELECT COALESCE(SUM(cost_ron),0) FROM activities WHERE trip_id = $1)     AS activities_ron,
        (SELECT COALESCE(participants, 4) FROM trips WHERE id = $1)               AS participants
      `,
      [tripId]
    );
    const s = rows[0];
    const accommodations = Number(s.accommodations_ron);
    const flights = Number(s.flights_ron);
    const transports = Number(s.transports_ron);
    const activities = Number(s.activities_ron);
    const total = accommodations + flights + transports + activities;
    // Participants are computed from the users assigned to the trip; the old
    // trips.participants column is only a sanity fallback (avoids /0).
    const { rows: memRows } = await this.db.query(
      `SELECT COUNT(*)::int AS c FROM trip_members tm
       JOIN users u ON u.id = tm.user_id
       WHERE tm.trip_id = $1 AND u.status = 'active'`,
      [tripId]
    );
    const participants =
      Number(memRows[0].c) > 0 ? Number(memRows[0].c) : Number(s.participants) || 4;

    // Unified per-person split across all cost entities: costs assigned to
    // specific users are charged to them directly; every item without (full)
    // assignments puts its remainder into a shared pool split evenly.
    const { rows: items } = await this.db.query(
      `
      SELECT 'accommodations' AS entity, id, cost_ron FROM accommodations WHERE trip_id = $1
      UNION ALL SELECT 'flights', id, cost_ron FROM flights WHERE trip_id = $1
      UNION ALL SELECT 'transports', id, cost_ron FROM transports WHERE trip_id = $1
      UNION ALL SELECT 'activities', id, cost_ron FROM activities WHERE trip_id = $1
      `,
      [tripId]
    );
    const idsByEntity: Record<string, number[]> = {};
    for (const it of items) (idsByEntity[it.entity] ??= []).push(it.id);
    const { rows: asg } = await this.db.query(
      `SELECT ia.entity, ia.entity_id, ia.user_id, ia.cost_ron, u.full_name, u.avatar_url
       FROM item_assignments ia JOIN users u ON u.id = ia.user_id
       WHERE (ia.entity = 'accommodations' AND ia.entity_id = ANY($1))
          OR (ia.entity = 'flights' AND ia.entity_id = ANY($2))
          OR (ia.entity = 'transports' AND ia.entity_id = ANY($3))
          OR (ia.entity = 'activities' AND ia.entity_id = ANY($4))`,
      [
        idsByEntity.accommodations ?? [],
        idsByEntity.flights ?? [],
        idsByEntity.transports ?? [],
        idsByEntity.activities ?? [],
      ]
    );
    let shared = 0;
    const byUser = new Map<number, any>();
    for (const a of asg) {
      if (!byUser.has(a.user_id)) {
        byUser.set(a.user_id, {
          userId: a.user_id,
          fullName: a.full_name,
          avatarUrl: a.avatar_url,
          assigned_ron: 0,
        });
      }
      byUser.get(a.user_id).assigned_ron += Number(a.cost_ron);
    }
    for (const it of items) {
      const assigned = asg
        .filter((a) => a.entity === it.entity && a.entity_id === it.id)
        .reduce((sum, a) => sum + Number(a.cost_ron), 0);
      shared += Math.max(0, Number(it.cost_ron) - assigned);
    }
    const basePerPerson = shared / participants;
    const perPerson = [...byUser.values()].map((u) => ({
      ...u,
      total_ron: basePerPerson + u.assigned_ron,
    }));

    return {
      accommodations_ron: accommodations,
      flights_ron: flights,
      transports_ron: transports,
      activities_ron: activities,
      total_ron: total,
      participants,
      per_person_ron: total / participants,
      base_per_person_ron: basePerPerson,
      per_person_breakdown: perPerson,
    };
  }
}