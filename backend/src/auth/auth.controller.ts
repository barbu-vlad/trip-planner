import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Patch,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import crypto from "node:crypto";
import { AuthGuard, type AuthUser } from "./auth.guards";
import {
  AuthService,
  USERNAME_RE,
  cleanAvatarUrl,
  cleanName,
  cleanUsername,
} from "./auth.service";
import { LoginThrottleService, fmtWait } from "./login-throttle.service";
import { DbService } from "../db/db.service";
import { AuditService } from "../audit/audit.service";

/** Client IP behind the reverse proxy (same pattern as the uploads route). */
function clientIp(req: Request): string {
  const hdr = (v: string | string[] | undefined) =>
    (Array.isArray(v) ? v[0] : v) || "";
  return (
    hdr(req.headers["x-forwarded-for"]).split(",")[0].trim() ||
    hdr(req.headers["x-real-ip"]).trim() ||
    req.ip ||
    "unknown"
  );
}

@Controller("auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly db: DbService,
    private readonly audit: AuditService,
    private readonly throttle: LoginThrottleService
  ) {}

  /** Admin login (username + password), with brute-force lockouts. */
  @Post("login")
  async login(@Body() body: any, @Req() req: Request) {
    const { username, password } = body || {};
    if (typeof username !== "string" || typeof password !== "string") {
      throw new BadRequestException("Username and password required");
    }
    const ip = clientIp(req);
    // Two lockout keys: per IP (thwarts username spraying) and per
    // IP+username (thwarts targeted guessing of one account).
    const ipKey = `ip:${ip}`;
    const userKey = `user:${ip}:${username.toLowerCase()}`;
    const waitSec = Math.max(this.throttle.lockedFor(ipKey), this.throttle.lockedFor(userKey));
    if (waitSec > 0) {
      throw new HttpException(
        `Too many failed sign-in attempts — try again in ${fmtWait(waitSec)}.`,
        429
      );
    }

    const { rows } = await this.db.query(
      "SELECT * FROM users WHERE username = $1 AND role = 'admin' AND status = 'active'",
      [username]
    );
    const user = rows[0];
    if (!user || !this.auth.verifyPassword(password, user.password_hash)) {
      const lockMin = Math.max(
        this.throttle.recordFailure(ipKey),
        this.throttle.recordFailure(userKey)
      );
      await this.audit.log(null, {
        action: "login_failed",
        entity: "auth",
        summary:
          `Failed admin sign-in for "@${username.slice(0, 40)}" from ${ip}` +
          (lockMin ? ` — locked out for ${lockMin} min` : ""),
      });
      if (lockMin) {
        throw new HttpException(
          `Too many failed sign-in attempts — try again in ${fmtWait(lockMin * 60)}.`,
          429
        );
      }
      throw new UnauthorizedException("Invalid username or password");
    }
    // Success clears both records.
    this.throttle.clear(ipKey);
    this.throttle.clear(userKey);
    req.user = { uid: user.id, username: user.username, sub: user.username, role: "admin" } as AuthUser;
    await this.audit.log(req.user, { action: "login", entity: "auth", summary: "Admin signed in" });
    return { token: this.auth.sessionToken(user), user: await this.auth.publicUser(user) };
  }

  /** Current user (token required). */
  @Get("me")
  async me(@Req() req: Request) {
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Not authenticated");
    const { rows } = await this.db.query("SELECT * FROM users WHERE id = $1", [payload.uid]);
    const user = rows[0];
    if (!user) throw new UnauthorizedException("User no longer exists");
    return { user: await this.auth.publicUser(user) };
  }

  /** Update the signed-in user's own profile (names + avatar). Token required. */
  @Patch("me")
  @UseGuards(AuthGuard)
  async updateMe(@Body() body: any, @Req() req: Request) {
    const user = (req as any).user as AuthUser;
    const { rows } = await this.db.query("SELECT * FROM users WHERE id = $1", [user.uid]);
    const u = rows[0];
    if (!u) throw new UnauthorizedException("User no longer exists");

    const firstName =
      body?.firstName !== undefined ? cleanName(body.firstName) : (u.first_name ?? "");
    const lastName = body?.lastName !== undefined ? cleanName(body.lastName) : (u.last_name ?? "");
    const avatarUrl =
      body?.avatarUrl !== undefined ? cleanAvatarUrl(body.avatarUrl) : u.avatar_url;

    if (firstName.length < 2) throw new BadRequestException("Please enter your first name");
    if (firstName.length > 80 || lastName.length > 80) {
      throw new BadRequestException("Names are too long");
    }

    const fullName = [firstName, lastName].filter(Boolean).join(" ");
    await this.db.query(
      `UPDATE users SET first_name = $1, last_name = $2, full_name = $3, avatar_url = $4 WHERE id = $5`,
      [firstName, lastName || null, fullName, avatarUrl, u.id]
    );
    const { rows: updated } = await this.db.query("SELECT * FROM users WHERE id = $1", [u.id]);
    req.user = {
      uid: u.id,
      username: updated[0].username,
      sub: updated[0].username,
      role: updated[0].role,
    } as AuthUser;
    await this.audit.log(req.user, {
      action: "profile_update",
      entity: "user",
      entityId: u.id,
      summary: `${updated[0].full_name} (@${updated[0].username}) updated their profile`,
    });
    return { user: await this.auth.publicUser(updated[0]) };
  }

  // ---- Passkey signup (no password; account starts 'pending') ----

  @Post("signup")
  async signup(@Body() body: any) {
    const username = cleanUsername(body?.username);
    const firstName = cleanName(body?.firstName);
    const lastName = cleanName(body?.lastName);
    const avatarUrl = cleanAvatarUrl(body?.avatarUrl);
    if (!USERNAME_RE.test(username)) {
      throw new BadRequestException(
        "Username must be 3–30 characters: letters, numbers, dot, dash or underscore"
      );
    }
    if (firstName.length < 2) throw new BadRequestException("Please enter your first name");
    const { rows: existing } = await this.db.query("SELECT 1 FROM users WHERE username = $1", [
      username,
    ]);
    if (existing.length) throw new ConflictException("That username is already taken");

    const fullName = [firstName, lastName].filter(Boolean).join(" ");

    // Optional trip invite link: validate it now and carry the trip + role
    // into signupVerify so admin approval auto-assigns the user.
    let invite: {
      id: number;
      tripId: number;
      role: "viewer" | "editor";
      tripTitle: string;
    } | null = null;
    if (typeof body?.inviteToken === "string" && body.inviteToken.trim()) {
      const token = body.inviteToken.trim();
      const { rows: invRows } = await this.db.query(
        `SELECT il.id, il.trip_id, il.role, il.expires_at, il.max_uses, il.uses, t.title
         FROM invite_links il JOIN trips t ON t.id = il.trip_id
         WHERE il.token = $1`,
        [token]
      );
      if (!invRows.length) {
        throw new BadRequestException("This invite link is no longer valid");
      }
      const inv = invRows[0];
      if (inv.expires_at && new Date(inv.expires_at).getTime() < Date.now()) {
        throw new BadRequestException("This invite link has expired");
      }
      if (inv.max_uses != null && inv.uses >= inv.max_uses) {
        throw new BadRequestException("This invite link has reached its maximum number of uses");
      }
      invite = {
        id: inv.id,
        tripId: inv.trip_id,
        role: inv.role === "editor" ? "editor" : "viewer",
        tripTitle: inv.title,
      };
    }

    const options = await this.auth.registrationOptions({
      userName: username,
      userDisplayName: fullName,
    });
    const registrationId = crypto.randomBytes(16).toString("base64url");
    this.auth.putChallenge(registrationId, {
      options,
      username,
      firstName,
      lastName,
      fullName,
      avatarUrl: avatarUrl || null,
      invite,
    });
    return { registrationId, options };
  }

  @Post("signup/verify")
  async signupVerify(@Body() body: any, @Req() req: Request) {
    const entry = this.auth.takeChallenge(body?.registrationId);
    if (!entry) throw new BadRequestException("Signup expired — please start again");
    let verification;
    try {
      verification = await this.auth.verifyRegistration(body?.credential, entry.options.challenge);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException("Passkey verification failed");
    }
    const cred = verification.registrationInfo.credential;
    const inv = entry.invite as {
      id: number;
      tripId: number;
      role: "viewer" | "editor";
      tripTitle: string;
    } | null;
    const { rows } = await this.db.query(
      `INSERT INTO users (username, first_name, last_name, full_name, avatar_url, status, invited_trip_id, invited_role)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7) RETURNING *`,
      [
        entry.username,
        entry.firstName,
        entry.lastName || null,
        entry.fullName,
        entry.avatarUrl,
        inv?.tripId ?? null,
        inv?.role ?? null,
      ]
    );
    const user = rows[0];
    if (inv) {
      await this.db.query(
        `UPDATE invite_links SET uses = uses + 1 WHERE id = $1`,
        [inv.id]
      );
    }
    await this.db.query(
      `INSERT INTO passkey_credentials (user_id, credential_id, public_key, counter, transports)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        user.id,
        this.auth.credIdB64(cred.id),
        Buffer.from(cred.publicKey).toString("base64"),
        Number(cred.counter) || 0,
        (cred.transports || []).join(","),
      ]
    );
    req.user = { uid: user.id, username: user.username, sub: user.username, role: user.role } as AuthUser;
    await this.audit.log(req.user, {
      action: "signup",
      entity: "user",
      entityId: user.id,
      tripId: inv?.tripId ?? undefined,
      summary: inv
        ? `${user.full_name} (@${user.username}) signed up via invite to "${inv.tripTitle}" (${inv.role}) — waiting for approval`
        : `${user.full_name} (@${user.username}) signed up — waiting for approval`,
    });
    return {
      ok: true,
      status: "pending",
      message: inv
        ? `Account created. Once an admin approves it, you'll automatically be added to "${inv.tripTitle}" as ${inv.role}.`
        : "Account created. An admin needs to activate it and assign you to a trip.",
    };
  }

  // ---- Passkey login (active accounts only) ----

  @Post("passkey/login/options")
  async passkeyLoginOptions(@Body() body: any) {
    const username = cleanUsername(body?.username);
    const { rows } = await this.db.query("SELECT * FROM users WHERE username = $1", [username]);
    const user = rows[0];
    if (!user) throw new NotFoundException("No account found with that username");
    if (user.status === "pending")
      throw new ForbiddenException("Your account is waiting for admin approval.");
    if (user.status !== "active") throw new ForbiddenException("This account has been disabled.");
    const { rows: creds } = await this.db.query(
      "SELECT * FROM passkey_credentials WHERE user_id = $1",
      [user.id]
    );
    if (!creds.length) throw new BadRequestException("This account has no passkey");
    const options = await this.auth.authenticationOptions(
      creds.map((c) => ({
        id: c.credential_id,
        transports: c.transports ? c.transports.split(",").filter(Boolean) : undefined,
      }))
    );
    const authId = crypto.randomBytes(16).toString("base64url");
    this.auth.putChallenge(authId, { options, user });
    return { authId, options };
  }

  @Post("passkey/login/verify")
  async passkeyLoginVerify(@Body() body: any, @Req() req: Request) {
    const entry = this.auth.takeChallenge(body?.authId);
    if (!entry) throw new BadRequestException("Login expired — please try again");
    const { rows: credRows } = await this.db.query(
      `SELECT pc.* FROM passkey_credentials pc
       WHERE pc.user_id = $1 AND pc.credential_id = $2`,
      [entry.user.id, body?.credential?.id]
    );
    const cred = credRows[0];
    if (!cred) throw new BadRequestException("Unknown passkey");
    let verification;
    try {
      verification = await this.auth.verifyAuthentication(
        body?.credential,
        entry.options.challenge,
        {
          id: cred.credential_id,
          publicKey: Buffer.from(cred.public_key, "base64"),
          counter: Number(cred.counter),
        }
      );
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    if (!verification.verified) throw new UnauthorizedException("Passkey verification failed");
    await this.db.query("UPDATE passkey_credentials SET counter = $1 WHERE id = $2", [
      Number(verification.authenticationInfo?.newCounter) || 0,
      cred.id,
    ]);
    req.user = {
      uid: entry.user.id,
      username: entry.user.username,
      sub: entry.user.username,
      role: entry.user.role,
    } as AuthUser;
    await this.audit.log(req.user, {
      action: "login",
      entity: "auth",
      summary: `${entry.user.full_name} signed in with a passkey`,
    });
    return { token: this.auth.sessionToken(entry.user), user: await this.auth.publicUser(entry.user) };
  }

  // ---- Register additional passkeys while signed in ----

  @Post("passkeys/register/options")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async passkeyRegisterOptions(@Req() req: Request) {
    const user = (req as any).user as AuthUser;
    const { rows } = await this.db.query("SELECT * FROM users WHERE id = $1", [user.uid]);
    const u = rows[0];
    if (!u || u.status !== "active") throw new ForbiddenException("Account is not active");
    const { rows: creds } = await this.db.query(
      "SELECT credential_id, transports FROM passkey_credentials WHERE user_id = $1",
      [u.id]
    );
    const options = await this.auth.registrationOptions({
      userName: u.username || u.full_name,
      userDisplayName: u.full_name,
      excludeCredentials: creds.map((c) => ({
        id: c.credential_id,
        transports: c.transports ? c.transports.split(",").filter(Boolean) : undefined,
      })),
    });
    const registrationId = crypto.randomBytes(16).toString("base64url");
    this.auth.putChallenge(registrationId, { options, uid: u.id });
    return { registrationId, options };
  }

  @Post("passkeys/register/verify")
  @HttpCode(200)
  @UseGuards(AuthGuard)
  async passkeyRegisterVerify(@Body() body: any, @Req() req: Request) {
    const user = (req as any).user as AuthUser;
    const entry = this.auth.takeChallenge(body?.registrationId);
    if (!entry || entry.uid !== user.uid) {
      throw new BadRequestException("Registration expired — please try again");
    }
    let verification;
    try {
      verification = await this.auth.verifyRegistration(body?.credential, entry.options.challenge);
    } catch (e: any) {
      throw new BadRequestException(e.message);
    }
    if (!verification.verified || !verification.registrationInfo) {
      throw new BadRequestException("Passkey verification failed");
    }
    const cred = verification.registrationInfo.credential;
    const { rowCount } = await this.db.query(
      `INSERT INTO passkey_credentials (user_id, credential_id, public_key, counter, transports)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (credential_id) DO NOTHING`,
      [
        user.uid,
        this.auth.credIdB64(cred.id),
        Buffer.from(cred.publicKey).toString("base64"),
        Number(cred.counter) || 0,
        (cred.transports || []).join(","),
      ]
    );
    if (!rowCount) throw new ConflictException("This passkey is already registered");
    return { ok: true };
  }
}

