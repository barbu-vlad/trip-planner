import {
  BadRequestException,
  GoneException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import * as crypto from "crypto";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";
import { AuditService } from "../audit/audit.service";

export interface InviteLinkRow {
  id: number;
  trip_id: number;
  token: string;
  role: "viewer" | "editor";
  expires_at: string | null;
  max_uses: number | null;
  uses: number;
  created_by: string | null;
  created_at: string;
}

interface ActorUser {
  uid?: number;
  username?: string | null;
  sub?: string | null;
}

@Injectable()
export class InvitesService {
  constructor(
    private readonly db: DbService,
    private readonly config: AppConfigService,
    private readonly audit: AuditService
  ) {}

  private publicUrlFor(token: string) {
    return `${this.config.publicUrl.replace(/\/$/, "")}/invite/${token}`;
  }

  /** Editor/admin creates an invite link for a trip with a target role. */
  async create(
    tripId: number,
    body: Record<string, any>,
    actor: ActorUser | null
  ) {
    const role: "viewer" | "editor" =
      body?.role === "editor" ? "editor" : "viewer";

    let expiresAt: string | null = null;
    if (body?.expiresAt) {
      const d = new Date(String(body.expiresAt));
      if (Number.isNaN(d.getTime()))
        throw new BadRequestException("expiresAt is not a valid date");
      if (d.getTime() <= Date.now())
        throw new BadRequestException("expiresAt must be in the future");
      expiresAt = d.toISOString();
    }

    let maxUses: number | null = null;
    if (body?.maxUses !== undefined && body?.maxUses !== null && body?.maxUses !== "") {
      const n = Number(body.maxUses);
      if (!Number.isInteger(n) || n < 1 || n > 1000) {
        throw new BadRequestException("maxUses must be an integer between 1 and 1000");
      }
      maxUses = n;
    }

    const token = crypto.randomBytes(16).toString("base64url");
    const who = actor?.username ?? actor?.sub ?? null;

    const { rows } = await this.db.query(
      `INSERT INTO invite_links (trip_id, token, role, expires_at, max_uses, created_by)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
      [tripId, token, role, expiresAt, maxUses, who]
    );
    const link = rows[0] as InviteLinkRow;
    const url = this.publicUrlFor(token);

    await this.audit.log(actor, {
      action: "create",
      entity: "invite_link",
      entityId: link.id,
      tripId,
      summary:
        `Created ${role} invite link #${link.id}` +
        (expiresAt ? ` (expires ${expiresAt.slice(0, 10)})` : " (no expiry)") +
        (maxUses ? ` · max ${maxUses} use${maxUses === 1 ? "" : "s"}` : ""),
    });

    return {
      id: link.id,
      url,
      role: link.role,
      expiresAt: link.expires_at,
      maxUses: link.max_uses,
      uses: link.uses,
      createdBy: link.created_by,
      createdAt: link.created_at,
      expired: false,
      exhausted: false,
    };
  }

  /** List invite links of a trip (owner/editor view). */
  async list(tripId: number) {
    const { rows } = await this.db.query(
      `SELECT id, token, role, expires_at, max_uses, uses, created_by, created_at
       FROM invite_links WHERE trip_id = $1 ORDER BY id DESC`,
      [tripId]
    );
    return rows.map((r: InviteLinkRow) => ({
      id: r.id,
      url: this.publicUrlFor(r.token),
      role: r.role,
      expiresAt: r.expires_at,
      maxUses: r.max_uses,
      uses: r.uses,
      createdBy: r.created_by,
      createdAt: r.created_at,
      expired: !!r.expires_at && new Date(r.expires_at).getTime() < Date.now(),
      exhausted: r.max_uses != null && r.uses >= r.max_uses,
    }));
  }

  /** Revoke one invite link. */
  async revoke(tripId: number, id: string, actor: ActorUser | null) {
    const { rows } = await this.db.query(
      `DELETE FROM invite_links WHERE id = $1 AND trip_id = $2 RETURNING id`,
      [id, tripId]
    );
    if (!rows.length) throw new NotFoundException("Invite link not found");
    await this.audit.log(actor, {
      action: "delete",
      entity: "invite_link",
      entityId: Number(id),
      tripId,
      summary: `Revoked invite link #${id}`,
    });
    return { ok: true };
  }

  /**
   * Public lookup & validation of an invite token.
   * Throws 404 if unknown, 410 if expired or max uses reached.
   */
  async resolve(token: string) {
    const { rows } = await this.db.query(
      `SELECT il.*, t.slug, t.title, t.subtitle, t.start_date, t.end_date, t.logo_url, t.flag
       FROM invite_links il JOIN trips t ON t.id = il.trip_id
       WHERE il.token = $1`,
      [token]
    );
    if (!rows.length) throw new NotFoundException("This invite link is no longer valid");
    const row = rows[0];
    if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
      throw new GoneException("This invite link has expired");
    }
    if (row.max_uses != null && row.uses >= row.max_uses) {
      throw new GoneException("This invite link has reached its maximum number of uses");
    }
    return {
      id: row.id as number,
      tripId: row.trip_id as number,
      role: row.role as "viewer" | "editor",
      expiresAt: row.expires_at as string | null,
      maxUses: row.max_uses as number | null,
      uses: row.uses as number,
      trip: {
        slug: row.slug as string,
        title: row.title as string,
        subtitle: row.subtitle as string | null,
        start_date: row.start_date as string | null,
        end_date: row.end_date as string | null,
        logo_url: row.logo_url as string | null,
        flag: row.flag as string | null,
      },
    };
  }
}
