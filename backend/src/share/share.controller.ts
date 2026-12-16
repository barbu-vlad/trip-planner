import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { TripGuard, TripId, type AuthUser } from "../auth/auth.guards";
import { AuthService } from "../auth/auth.service";
import { ShareService } from "./share.service";

/**
 * Owner-side share-link management (under /api/trips/:slug/share).
 * TripGuard resolves the slug and requires the editor role for the writes.
 */
@Controller("trips/:slug/share")
@UseGuards(TripGuard)
export class ShareAdminController {
  constructor(
    private readonly shares: ShareService,
    private readonly auth: AuthService
  ) {}

  /** POST — create a link; response carries the plaintext password once. */
  @Post()
  create(@TripId() tripId: number, @Body() body: any, @Req() req: Request) {
    return this.shares.create(tripId, body, (req as any).user as AuthUser);
  }

  /** GET — all share links of the trip. */
  @Get()
  list(@TripId() tripId: number) {
    return this.shares.list(tripId);
  }

  /** DELETE /:id — revoke one link. */
  @Delete(":id")
  revoke(@TripId() tripId: number, @Param("id") id: string, @Req() req: Request) {
    return this.shares.revoke(tripId, id, (req as any).user as AuthUser);
  }
}

/**
 * Public, unauthenticated endpoints for people who received a share link.
 * 1. POST /:token/verify { password } → short-lived scoped access token.
 * 2. GET  /:token/data  (Bearer access token) → read-only trip payload.
 */
@Controller("public/share")
export class SharePublicController {
  constructor(
    private readonly shares: ShareService,
    private readonly auth: AuthService
  ) {}

  @Post(":token/verify")
  async verify(@Param("token") token: string, @Body() body: any) {
    const link = await this.shares.verify(token, String(body?.password ?? ""));
    return {
      accessToken: this.shares.accessToken(link),
      hideSensitive: link.hide_sensitive,
      expiresAt: link.expires_at,
      trip: {
        slug: link.slug,
        title: (link as any).title,
      },
    };
  }

  @Get(":token/data")
  data(@Param("token") token: string, @Req() req: Request) {
    const payload = this.auth.readBearer(req.headers.authorization);
    if (!payload) throw new UnauthorizedException("Open the link with its password first");
    return this.shares.data(token, payload);
  }
}