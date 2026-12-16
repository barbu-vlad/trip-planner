import {
  BadRequestException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from "@nestjs/common";
import * as crypto from "crypto";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";
import { AuthService, type TokenPayload } from "../auth/auth.service";
import { CostsService } from "../costs/costs.service";
import { ENTITIES } from "../costs/entities.config";
import { AuditService } from "../audit/audit.service";

/** Lifetime of the short-lived access token issued after a password check. */
const ACCESS_TTL_MS = 24 * 3600 * 1000;
/** Unambiguous alphabet (no I/O/0/1) so the password can be read aloud. */
const PASS_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
/** 4 groups × 4 chars — 31^16 ≈ 2^79 bits, comfortably "strong". */
const PASS_GROUPS = 4;
const PASS_GROUP_LEN = 4;

export interface ShareLink {
  id: number;
  trip_id: number;
  token: string;
  hide_sensitive: boolean;
  expires_at: string | null;
  short_url: string | null;
  created_by: string | null;
  created_at: string;
  last_seen: string | null;
}

interface ActorUser {
  username?: string | null;
  sub?: string | null;
}

@Injectable()
export class ShareService {
  constructor(
    private readonly db: DbService,
    private readonly auth: AuthService,
    private readonly config: AppConfigService,
    private readonly costs: CostsService,
    private readonly audit: AuditService
  ) {}

  /** Random readable strong password, e.g. "K7QM-3XPD-R9VT-B2HN". */
  private generatePassword(): string {
    const groups: string[] = [];
    for (let g = 0; g < PASS_GROUPS; g++) {
      let s = "";
      for (let i = 0; i < PASS_GROUP_LEN; i++)
        s += PASS_ALPHABET[crypto.randomInt(PASS_ALPHABET.length)];
      groups.push(s);
    }
    return groups.join("-");
  }

  /** Best-effort TinyURL shortening (public api-create.php, no key). */
  private async shorten(url: string): Promise<string | null> {
    try {
      const res = await fetch(
        `https://tinyurl.com/api-create.php?url=${encodeURIComponent(url)}`,
        { signal: AbortSignal.timeout(5000) }
      );
      if (!res.ok) return null;
      const text = (await res.text()).trim();
      return /^https?:\/\/(tinyurl\.com|is\.gd)\//i.test(text) ? text : null;
    } catch {
      return null;
    }
  }

  /** Editor creates a share link; the plaintext password is returned once. */
  async create(
    tripId: number,
    body: Record<string, any>,
    actor: ActorUser | null
  ) {
    // Sensitive data (per-person costs, settlements) is hidden unless the
    // creator explicitly opts out — the UI checkbox is checked by default.
    const hideSensitive = body?.hideSensitive !== false;

    let expiresAt: string | null = null;
    if (body?.expiresAt) {
      const d = new Date(String(body.expiresAt));
      if (Number.isNaN(d.getTime()))
        throw new BadRequestException("expiresAt is not a valid date");
      if (d.getTime() <= Date.now())
        throw new BadRequestException("expiresAt must be in the future");
      expiresAt = d.toISOString();
    }

    const token = crypto.randomBytes(16).toString("base64url");
    const password = this.generatePassword();
    const url = `${this.config.publicUrl.replace(/\/$/, "")}/share/${token}`;
    const shortUrl = await this.shorten(url);
    const who = actor?.username ?? actor?.sub ?? null;

    const { rows } = await this.db.query(
      `INSERT INTO share_links (trip_id, token, pass_hash, hide_sensitive, expires_at, short_url, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [
        tripId,
        token,
        this.auth.hashPassword(password),
        hideSensitive,
        expiresAt,
        shortUrl,
        who,
      ]
    );
    const link = rows[0] as ShareLink;
    await this.audit.log(actor, {
      action: "create",
      entity: "share_link",
      entityId: link.id,
      tripId,
      summary:
        `Created share link #${link.id}` +
        (expiresAt ? ` (expires ${expiresAt.slice(0, 10)})` : " (no expiry)") +
        (hideSensitive ? " — sensitive data hidden" : " — sensitive data VISIBLE"),
    });
    return {
      id: link.id,
      url,
      shortUrl,
      password,
      hideSensitive,
      expiresAt,
    };
  }

  /** Active share links of a trip (owner view — tokens included). */
  async list(tripId: number) {
    const { rows } = await this.db.query(
      `SELECT id, token, hide_sensitive, expires_at, short_url, created_by, created_at, last_seen
       FROM share_links WHERE trip_id = $1 ORDER BY id DESC`,
      [tripId]
    );
    const base = this.config.publicUrl.replace(/\/$/, "");
    return rows.map((r: ShareLink) => ({
      id: r.id,
      url: `${base}/share/${r.token}`,
      shortUrl: r.short_url,
      hideSensitive: r.hide_sensitive,
      expiresAt: r.expires_at,
      createdBy: r.created_by,
      createdAt: r.created_at,
      lastSeen: r.last_seen,
      expired: !!r.expires_at && new Date(r.expires_at).getTime() < Date.now(),
    }));
  }

  /** Revoke one link of a trip. */
  async revoke(tripId: number, id: string, actor: ActorUser | null) {
    const { rows } = await this.db.query(
      `DELETE FROM share_links WHERE id = $1 AND trip_id = $2 RETURNING id`,
      [id, tripId]
    );
    if (!rows.length) throw new NotFoundException("Share link not found");
    await this.audit.log(actor, {
      action: "delete",
      entity: "share_link",
      entityId: Number(id),
      tripId,
      summary: `Revoked share link #${id}`,
    });
    return { ok: true };
  }

  /**
   * Public password check: verifies token + expiry + password, records the
   * hit and returns the link row. Throws 404/410/401 with friendly messages.
   */
  async verify(token: string, password: string): Promise<ShareLink & { slug: string }> {
    const { rows } = await this.db.query(
      `SELECT sl.*, t.slug, t.title FROM share_links sl JOIN trips t ON t.id = sl.trip_id
       WHERE sl.token = $1`,
      [token]
    );
    if (!rows.length) throw new NotFoundException("This share link is no longer valid");
    const link = rows[0];
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now())
      throw new GoneException("This share link has expired");
    if (!this.auth.verifyPassword(String(password ?? ""), link.pass_hash))
      throw new UnauthorizedException("Wrong password for this share link");
    await this.db.query(`UPDATE share_links SET last_seen = now() WHERE id = $1`, [link.id]);
    return link;
  }

  /** Short-lived scoped token handed out after a successful verify. */
  accessToken(link: ShareLink): string {
    const linkExp = link.expires_at ? new Date(link.expires_at).getTime() : Infinity;
    return this.auth.signToken({
      sub: `share:${link.id}`,
      uid: 0,
      role: "share",
      share: link.token,
      exp: Math.min(Date.now() + ACCESS_TTL_MS, linkExp),
    });
  }

  /**
   * Read-only trip data behind a share access token. When the link hides
   * sensitive data, per-user assignments, payers, "updated by" names and the
   * crew list are stripped before the response leaves the server.
   */
  async data(token: string, payload: TokenPayload) {
    // `share` is the scoped claim added by accessToken() (not part of the
    // generic TokenPayload shape, hence the cast).
    if (payload.role !== "share" || (payload as any).share !== token)
      throw new UnauthorizedException("Share access token required");
    const { rows } = await this.db.query(
      `SELECT * FROM share_links WHERE token = $1`,
      [token]
    );
    if (!rows.length) throw new NotFoundException("This share link is no longer valid");
    const link = rows[0] as ShareLink;
    if (link.expires_at && new Date(link.expires_at).getTime() < Date.now())
      throw new GoneException("This share link has expired");

    const { rows: tripRows } = await this.db.query(
      `SELECT id, slug, title, subtitle, start_date, end_date, currency, logo_url, transport
       FROM trips WHERE id = $1`,
      [link.trip_id]
    );
    if (!tripRows.length) throw new NotFoundException("Trip not found");
    const trip: Record<string, any> = tripRows[0];

    const hide = link.hide_sensitive;
    const lists: Record<string, any[]> = {};
    for (const entity of Object.keys(ENTITIES)) {
      const cfg = ENTITIES[entity];
      const rowsOut = await this.costs.list(cfg, link.trip_id);
      lists[entity] = hide
        ? rowsOut.map(({ assignments, payers, updated_by, updated_at, ...rest }: any) => rest)
        : rowsOut;
    }

    // The crew (names/avatars) is people data — only exposed when the owner
    // chose to show sensitive information.
    let assignedUsers: any[] | undefined;
    if (!hide) {
      const { rows: mem } = await this.db.query(
        `SELECT u.full_name FROM trip_members tm JOIN users u ON u.id = tm.user_id
         WHERE tm.trip_id = $1 AND u.status = 'active' ORDER BY u.full_name`,
        [link.trip_id]
      );
      assignedUsers = mem.map((m: any) => ({ fullName: m.full_name, avatarUrl: null, role: "viewer" }));
    }

    return {
      hideSensitive: hide,
      expiresAt: link.expires_at,
      trip: hide ? trip : { ...trip, assigned_users: assignedUsers },
      ...lists,
    };
  }
}