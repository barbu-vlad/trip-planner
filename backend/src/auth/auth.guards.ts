import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  createParamDecorator,
  type ExecutionContext as NestExecutionContext,
} from "@nestjs/common";
import { AuthService, type TokenPayload } from "./auth.service";
import { DbService } from "../db/db.service";

export interface AuthUser extends TokenPayload {}

declare module "express" {
  interface Request {
    user?: AuthUser;
    tripId?: number;
  }
}

/** The verified token payload (set by AuthGuard/AdminGuard/TripGuard). */
export const CurrentUser = createParamDecorator((_data: unknown, ctx: NestExecutionContext) =>
  ctx.switchToHttp().getRequest().user as AuthUser
);

/** The trip id resolved from :slug by TripGuard. */
export const TripId = createParamDecorator((_data: unknown, ctx: NestExecutionContext) =>
  ctx.switchToHttp().getRequest().tripId as number
);

/** Any valid token (admin or member). */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Sign in required");
    req.user = payload;
    return true;
  }
}

/** Admin-only (user management, trip creation, poll triggers). */
@Injectable()
export class AdminGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  canActivate(ctx: ExecutionContext): boolean {
    const req = ctx.switchToHttp().getRequest();
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Admin login required");
    if (payload.role !== "admin") throw new ForbiddenException("Admin access required");
    req.user = payload;
    return true;
  }
}

/**
 * Guard for everything under /api/trips/:slug/* — the equivalent of the
 * original resolveTrip + tripGuard middleware chain:
 *  1. resolve :slug → tripId (404 "Trip not found"),
 *  2. require a valid token (401),
 *  3. admins pass; members need an active membership (403 otherwise),
 *  4. writes additionally require the 'editor' role.
 * The resolved tripId is attached to the request for @TripId().
 */
@Injectable()
export class TripGuard implements CanActivate {
  constructor(
    private readonly auth: AuthService,
    private readonly db: DbService
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const slug = req.params.slug;

    const { rows } = await this.db.query("SELECT id, slug FROM trips WHERE slug = $1", [slug]);
    if (!rows.length) throw new NotFoundException("Trip not found");
    const tripId: number = rows[0].id;
    req.tripId = tripId;

    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Sign in to view trips");
    req.user = payload;
    if (payload.role === "admin") return true;

    const { rows: mem } = await this.db.query(
      `SELECT tm.role FROM trip_members tm JOIN users u ON u.id = tm.user_id
       WHERE tm.trip_id = $1 AND tm.user_id = $2 AND u.status = 'active'`,
      [tripId, payload.uid]
    );
    if (!mem.length)
      throw new ForbiddenException("This trip is not assigned to your account");
    const isWrite = !["GET", "HEAD", "OPTIONS"].includes(req.method);
    if (isWrite && mem[0].role !== "editor")
      throw new ForbiddenException("Editor access to this trip is required");
    return true;
  }
}

