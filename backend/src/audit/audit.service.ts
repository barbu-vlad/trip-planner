import { Injectable, Logger } from "@nestjs/common";
import { DbService } from "../db/db.service";

export interface AuditUser {
  uid?: number;
  username?: string | null;
  sub?: string;
}

export interface AuditEntry {
  action: string;
  entity?: string | null;
  entityId?: number | string | null;
  tripId?: number | null;
  summary?: string | null;
}

/**
 * Audit log: every meaningful action (CRUD on trip content, auth events,
 * user management) records WHO did WHAT, WHERE and WHEN.
 * Fire-and-forget: auditing must never break the request it describes.
 */
@Injectable()
export class AuditService {
  private readonly logger = new Logger("audit");

  constructor(private readonly db: DbService) {}

  async log(user: AuditUser | null | undefined, entry: AuditEntry) {
    try {
      await this.db.query(
        `INSERT INTO audit_log (user_id, username, action, entity, entity_id, trip_id, summary)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [
          user?.uid ?? null,
          user?.username ?? user?.sub ?? "system",
          entry.action,
          entry.entity ?? null,
          entry.entityId != null ? String(entry.entityId) : null,
          entry.tripId ?? null,
          entry.summary ?? null,
        ]
      );
    } catch (e: any) {
      this.logger.error(e.message);
    }
  }

  /** Best-effort human label for a content row (title/name/code/…). */
  rowLabel(table: string, row: Record<string, any> | null): string | null {
    if (!row) return null;
    return row.title || row.name || row.code || null;
  }
}