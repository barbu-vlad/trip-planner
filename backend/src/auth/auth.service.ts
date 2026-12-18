import crypto from "node:crypto";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
} from "@simplewebauthn/server";
import { BadRequestException, Injectable, OnModuleInit } from "@nestjs/common";
import { AppConfigService } from "../config/app-config.service";
import { DbService } from "../db/db.service";

/**
 * Auth model (unchanged from the Express original):
 *  - admin: username/password (credentials synced from ADMIN_USERNAME /
 *    ADMIN_PASSWORD env vars into the users table on boot), role = 'admin'.
 *  - members: sign up with full name + optional avatar + a passkey only
 *    (WebAuthn, no passwords). New accounts are 'pending' until an admin
 *    activates them and assigns them to trips (viewer/editor).
 *  - tokens: HMAC-signed (7 day expiry), payload { sub, uid, role, exp }.
 */

export interface TokenPayload {
  sub: string;
  username?: string | null;
  uid: number;
  role: string;
  exp: number;
}

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const CHALLENGE_TTL_MS = 5 * 60 * 1000;

export const USERNAME_RE = /^[a-z0-9_.-]{3,30}$/;

export function cleanName(s: unknown): string {
  return typeof s === "string" ? s.trim().replace(/\s+/g, " ").slice(0, 80) : "";
}

export function cleanUsername(s: unknown): string {
  return typeof s === "string" ? s.trim().toLowerCase().slice(0, 30) : "";
}

/**
 * Validate/normalise a user avatar value. Accepted forms:
 *  - null / ""            → no avatar (null)
 *  - data:image/… URL     → inline image, capped at ~500 KB of text
 *  - /uploads/… path      → image uploaded via the frontend's /api/uploads
 *  - http(s)://… URL      → pasted remote link
 * Anything else is a BadRequest — previously only inline data URLs were
 * allowed, so avatars uploaded through the signup form were rejected.
 */
export function cleanAvatarUrl(v: unknown): string | null {
  if (v == null) return null;
  if (typeof v !== "string") {
    throw new BadRequestException("Avatar must be an image link or a small image");
  }
  const s = v.trim();
  if (!s) return null;
  if (s.startsWith("data:image/") && s.length <= 500_000) return s;
  if (s.startsWith("/uploads/") && s.length <= 500) return s;
  if (/^https?:\/\/\S{1,2000}$/.test(s)) return s;
  throw new BadRequestException("Avatar must be an image link or a small image");
}

// Normalize a WebAuthn credential id to its base64url STRING form.
// @simplewebauthn v13 returns `id` as an already-base64url string; running
// Buffer.from(id) on it would UTF-8-encode that string and base64 it AGAIN,
// producing an id no authenticator can match.
function credIdB64(id: unknown): string {
  if (typeof id === "string") return id;
  return Buffer.from(id as Buffer).toString("base64url");
}

@Injectable()
export class AuthService implements OnModuleInit {
  private readonly rpId: string;
  private readonly rpOrigin: string;
  private readonly rpName = "Trip Planner";
  /** WebAuthn challenge store (in-memory, short lived). */
  private readonly challenges = new Map<string, { data: any; exp: number }>();

  constructor(
    private readonly config: AppConfigService,
    private readonly db: DbService
  ) {
    this.rpId = new URL(this.config.publicUrl).hostname;
    this.rpOrigin = this.config.publicUrl;
  }

  onModuleInit() {
    // Expire stale challenges; unref so it never holds the process open.
    setInterval(() => {
      const now = Date.now();
      for (const [k, v] of this.challenges) if (v.exp < now) this.challenges.delete(k);
    }, 60_000).unref();
  }

  // ---------------- tokens ----------------

  signToken(payload: Record<string, unknown>): string {
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = crypto
      .createHmac("sha256", this.config.authSecret)
      .update(body)
      .digest("base64url");
    return `${body}.${sig}`;
  }

  verifyToken(token: unknown): TokenPayload | null {
    if (typeof token !== "string" || !token.includes(".")) return null;
    const [body, sig] = token.split(".");
    const expected = crypto
      .createHmac("sha256", this.config.authSecret)
      .update(body)
      .digest("base64url");
    let ok: boolean;
    try {
      ok = crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    } catch {
      return null;
    }
    if (!ok) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
      if (!payload.exp || payload.exp < Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  }

  /** Bearer token from an Authorization header, verified (null when absent/bad). */
  readBearer(headerValue: string | undefined): TokenPayload | null {
    const header = headerValue || "";
    if (!header.startsWith("Bearer ")) return null;
    return this.verifyToken(header.slice(7));
  }

  sessionToken(user: Record<string, any>): string {
    return this.signToken({
      sub: user.username || user.full_name,
      username: user.username,
      uid: user.id,
      role: user.role,
      exp: Date.now() + TOKEN_TTL_MS,
    });
  }

  // ---------------- passwords (scrypt) ----------------

  hashPassword(pass: string): string {
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = crypto.scryptSync(String(pass), salt, 64).toString("hex");
    return `${salt}:${hash}`;
  }

  verifyPassword(pass: string, stored: string | null): boolean {
    const [salt, hash] = String(stored || "").split(":");
    if (!salt || !hash) return false;
    const test = crypto.scryptSync(String(pass), salt, 64);
    const expected = Buffer.from(hash, "hex");
    return test.length === expected.length && crypto.timingSafeEqual(test, expected);
  }

  /** Keep the env-var admin in sync with the users table (bootstrap account). */
  async ensureAdminUser() {
    const { rows } = await this.db.query("SELECT id FROM users WHERE username = $1", [
      this.config.adminUser,
    ]);
    if (rows.length) {
      await this.db.query("UPDATE users SET password_hash = $1, status = 'active' WHERE id = $2", [
        this.hashPassword(this.config.adminPass),
        rows[0].id,
      ]);
    } else {
      await this.db.query(
        `INSERT INTO users (username, password_hash, role, full_name, status)
         VALUES ($1, $2, 'admin', $1, 'active')`,
        [this.config.adminUser, this.hashPassword(this.config.adminPass)]
      );
    }
  }

  // ---------------- user payloads ----------------

  async publicUser(u: Record<string, any>) {
    const { rows } = await this.db.query(
      `SELECT t.slug, tm.role FROM trip_members tm JOIN trips t ON t.id = tm.trip_id WHERE tm.user_id = $1`,
      [u.id]
    );
    let invitedTrip: {
      tripId: number;
      slug: string;
      title: string;
      role: "viewer" | "editor";
    } | null = null;
    if (u.status === "pending" && u.invited_trip_id) {
      const { rows: inv } = await this.db.query(
        `SELECT id, slug, title FROM trips WHERE id = $1`,
        [u.invited_trip_id]
      );
      if (inv.length) {
        invitedTrip = {
          tripId: inv[0].id,
          slug: inv[0].slug,
          title: inv[0].title,
          role: u.invited_role === "editor" ? "editor" : "viewer",
        };
      }
    }
    return {
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      firstName: u.first_name,
      lastName: u.last_name,
      avatarUrl: u.avatar_url,
      role: u.role,
      status: u.status,
      trips: u.id ? rows : [],
      ...(invitedTrip ? { invitedTrip } : {}),
    };
  }

  // ---------------- WebAuthn challenges ----------------

  putChallenge(key: string, data: unknown) {
    this.challenges.set(key, { data, exp: Date.now() + CHALLENGE_TTL_MS });
  }

  takeChallenge(key: unknown): any {
    if (typeof key !== "string") return null;
    const entry = this.challenges.get(key);
    this.challenges.delete(key);
    if (!entry || entry.exp < Date.now()) return null;
    return entry.data;
  }

  // ---------------- WebAuthn ceremonies ----------------

  async registrationOptions(opts: {
    userId?: Buffer;
    userName: string;
    userDisplayName: string;
    excludeCredentials?: { id: string; transports?: string[] }[];
  }) {
    return generateRegistrationOptions({
      rpName: this.rpName,
      rpID: this.rpId,
      userID: (opts.userId ?? crypto.randomBytes(16)) as any,
      userName: opts.userName,
      userDisplayName: opts.userDisplayName,
      attestationType: "none",
      excludeCredentials: opts.excludeCredentials as any,
      authenticatorSelection: {
        residentKey: "preferred",
        userVerification: "preferred",
      },
    });
  }

  async verifyRegistration(credential: unknown, expectedChallenge: string) {
    return verifyRegistrationResponse({
      response: credential as any,
      expectedChallenge,
      expectedOrigin: this.rpOrigin,
      expectedRPID: this.rpId,
    } as any);
  }

  async authenticationOptions(
    allowCredentials: { id: string; transports?: string[] }[]
  ) {
    return generateAuthenticationOptions({
      rpID: this.rpId,
      userVerification: "preferred",
      allowCredentials: allowCredentials as any,
    });
  }

  async verifyAuthentication(credential: unknown, expectedChallenge: string, stored: {
    id: string;
    publicKey: Buffer;
    counter: number;
  }) {
    return verifyAuthenticationResponse({
      response: credential as any,
      expectedChallenge,
      expectedOrigin: this.rpOrigin,
      expectedRPID: this.rpId,
      // simplewebauthn v13 names this option `credential` (older versions
      // called it `authenticator`); passing the wrong name leaves it
      // undefined and the counter check crashes.
      credential: {
        id: stored.id,
        publicKey: new Uint8Array(stored.publicKey) as unknown as Uint8Array<ArrayBuffer>,
        counter: stored.counter,
      },
    } as any);
  }

  credIdB64 = credIdB64;
}