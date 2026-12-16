import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { DbService } from "../db/db.service";
import { AuditService } from "../audit/audit.service";
import { EntityConfig, singularEntity } from "./entities.config";

export interface ActorUser {
  uid?: number;
  username?: string | null;
  sub?: string;
}

/**
 * Generic CRUD for the four cost entities, trip-scoped, with per-user
 * assignments/payers and audit logging. Ported 1:1 from the original
 * crud.js router + the entity handlers in index.js (same messages, same
 * status codes, same audit summaries).
 */
@Injectable()
export class CostsService {
  constructor(
    private readonly db: DbService,
    private readonly audit: AuditService
  ) {}

  /** List with per-user assignments AND payers attached. */
  async list(cfg: EntityConfig, tripId: number) {
    const { rows } = await this.db.query(
      `SELECT * FROM ${cfg.table} WHERE trip_id = $1 ORDER BY ${cfg.orderBy}`,
      [tripId]
    );
    return this.attachAssignments(cfg.table, rows);
  }

  /** One raw row (404 when missing) — the old crud GET /:id. */
  async getOne(cfg: EntityConfig, tripId: number, id: string) {
    const { rows } = await this.db.query(
      `SELECT * FROM ${cfg.table} WHERE id = $1 AND trip_id = $2`,
      [id, tripId]
    );
    if (!rows.length) throw new NotFoundException("Not found");
    return rows[0];
  }

  async create(cfg: EntityConfig, tripId: number, body: Record<string, any>, user: ActorUser | null) {
    this.validatePlanStatus(body);
    const cols = cfg.fields.filter((f) => body?.[f] !== undefined);
    cols.push("trip_id");
    const vals = cols.map((f) => (f === "trip_id" ? tripId : normalize(f, body[f])));
    const { rows } = await this.db.query(
      `INSERT INTO ${cfg.table} (${cols.join(",")}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(",")}) RETURNING *`,
      vals
    );
    const row = rows[0];
    await this.audit.log(user, {
      action: "create",
      entity: cfg.table,
      entityId: row.id,
      tripId,
      summary: `Created ${singularEntity(cfg.table)} "${this.audit.rowLabel(cfg.table, row) ?? "#" + row.id}"`,
    });
    return row;
  }

  async update(
    cfg: EntityConfig,
    tripId: number,
    id: string,
    body: Record<string, any>,
    user: ActorUser | null
  ) {
    this.validatePlanStatus(body);
    const cols = cfg.fields.filter((f) => body?.[f] !== undefined);
    if (!cols.length) throw new BadRequestException("No fields to update");
    // Stamp the last editor on every update.
    const who = user?.username ?? user?.sub ?? null;
    cols.push("updated_by");
    const vals = cols.map((f) => (f === "updated_by" ? who : normalize(f, body[f])));
    const set = cols.map((f, i) => `${f} = $${i + 1}`).join(",") + ", updated_at = now()";
    const { rows } = await this.db.query(
      `UPDATE ${cfg.table} SET ${set} WHERE id = $${cols.length + 1} AND trip_id = $${cols.length + 2} RETURNING *`,
      [...vals, id, tripId]
    );
    if (!rows.length) throw new NotFoundException("Not found");
    const row = rows[0];
    await this.audit.log(user, {
      action: "update",
      entity: cfg.table,
      entityId: row.id,
      tripId,
      summary: `Updated ${singularEntity(cfg.table)} "${this.audit.rowLabel(cfg.table, row) ?? "#" + row.id}"`,
    });
    return row;
  }

  async remove(cfg: EntityConfig, tripId: number, id: string, user: ActorUser | null) {
    const { rows: before } = await this.db.query(
      `SELECT * FROM ${cfg.table} WHERE id = $1 AND trip_id = $2`,
      [id, tripId]
    );
    if (!before.length) throw new NotFoundException("Not found");
    await this.db.query(`DELETE FROM ${cfg.table} WHERE id = $1 AND trip_id = $2`, [id, tripId]);
    await this.audit.log(user, {
      action: "delete",
      entity: cfg.table,
      entityId: id,
      tripId,
      summary: `Deleted ${singularEntity(cfg.table)} "${this.audit.rowLabel(cfg.table, before[0]) ?? "#" + id}"`,
    });
    return { ok: true };
  }

  /** plan_status only accepts the two workflow states (DB CHECK mirrors it). */
  private validatePlanStatus(body: Record<string, any> | undefined) {
    const v = body?.plan_status;
    if (v !== undefined && v !== null && v !== "draft" && v !== "confirmed")
      throw new BadRequestException("plan_status must be 'draft' or 'confirmed'");
  }

  /**
   * Replace one item's per-user list. `kind`: "assignments" (who bears the
   * cost) or "payers" (who actually paid — Splitwise-style settlement).
   * Recording at least one payer also confirms the item (draft → confirmed):
   * money actually changed hands, so the booking is settled. Removing payers
   * never un-confirms an item.
   */
  async putRelations(
    cfg: EntityConfig,
    tripId: number,
    itemId: string,
    kind: string,
    body: Record<string, any>,
    user: ActorUser | null
  ) {
    if (kind !== "assignments" && kind !== "payers") {
      throw new NotFoundException("Not found");
    }
    const isPayers = kind === "payers";
    const table = isPayers ? "item_payers" : "item_assignments";
    const amountCol = isPayers ? "paid_ron" : "cost_ron";
    const list = Array.isArray(body?.[kind]) ? body[kind] : null;
    if (!list) throw new BadRequestException(`${kind} array required`);

    const { rows: item } = await this.db.query(
      `SELECT * FROM ${cfg.table} WHERE id = $1 AND trip_id = $2`,
      [itemId, tripId]
    );
    if (!item.length) throw new NotFoundException("Item not found");

    await this.db.query(`DELETE FROM ${table} WHERE entity = $1 AND entity_id = $2`, [
      cfg.table,
      itemId,
    ]);
    for (const a of list) {
      const userId = Number(a.userId);
      const amount = Number(isPayers ? a.paidRon : a.costRon) || 0;
      if (!Number.isFinite(userId) || amount < 0) continue;
      await this.db.query(
        `INSERT INTO ${table} (entity, entity_id, user_id, ${amountCol})
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (entity, entity_id, user_id) DO UPDATE SET ${amountCol} = EXCLUDED.${amountCol}`,
        [cfg.table, itemId, userId, amount]
      );
    }
    // Payers recorded → the item is confirmed automatically.
    if (isPayers && list.length) {
      await this.db.query(
        `UPDATE ${cfg.table} SET plan_status = 'confirmed' WHERE id = $1 AND trip_id = $2`,
        [itemId, tripId]
      );
    }
    await this.audit.log(user, {
      action: "update",
      entity: cfg.table,
      entityId: Number(itemId),
      tripId,
      summary: isPayers
        ? `Recorded payments (${list.length} payer${list.length === 1 ? "" : "s"}) for ${singularEntity(cfg.table)} "${cfg.label(item[0]) || "#" + itemId}"`
        : `Assigned ${list.length} user${list.length === 1 ? "" : "s"} to ${singularEntity(cfg.table)} "${cfg.label(item[0]) || "#" + itemId}"` +
          (list.length === 0 ? " (shared by all)" : ""),
    });
    return { ok: true };
  }

  /** Attach per-user assignments AND payers to a list of content rows. */
  private async attachAssignments(entity: string, rows: Record<string, any>[]) {
    const ids = rows.map((r) => r.id);
    let asg: { rows: any[] };
    let pay: { rows: any[] };
    if (ids.length) {
      [asg, pay] = await Promise.all([
        this.db.query(
          `SELECT ia.entity_id, ia.user_id, ia.cost_ron, u.full_name, u.avatar_url
           FROM item_assignments ia JOIN users u ON u.id = ia.user_id
           WHERE ia.entity = $1 AND ia.entity_id = ANY($2)
           ORDER BY u.full_name`,
          [entity, ids]
        ),
        this.db.query(
          `SELECT ip.entity_id, ip.user_id, ip.paid_ron, u.full_name, u.avatar_url
           FROM item_payers ip JOIN users u ON u.id = ip.user_id
           WHERE ip.entity = $1 AND ip.entity_id = ANY($2)
           ORDER BY u.full_name`,
          [entity, ids]
        ),
      ]);
    } else {
      asg = { rows: [] };
      pay = { rows: [] };
    }
    return rows.map((r) => ({
      ...r,
      assignments: asg.rows
        .filter((a) => a.entity_id === r.id)
        .map((a) => ({
          userId: a.user_id,
          fullName: a.full_name,
          avatarUrl: a.avatar_url,
          cost_ron: a.cost_ron,
        })),
      payers: pay.rows
        .filter((p) => p.entity_id === r.id)
        .map((p) => ({
          userId: p.user_id,
          fullName: p.full_name,
          avatarUrl: p.avatar_url,
          paid_ron: p.paid_ron,
        })),
    }));
  }
}

/** Empty string / null → NULL; numeric columns coerced (invalid → NULL). */
function normalize(field: string, value: unknown): unknown {
  if (value === "" || value === null || value === undefined) return null;
  if (["lat", "lng", "cost_ron", "nights", "sort_order"].includes(field)) {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return value;
}