import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { TripGuard, TripId, type AuthUser } from "../auth/auth.guards";
import { InvitesService } from "./invites.service";

/**
 * Owner/editor invite-link management under /api/trips/:slug/invites.
 * TripGuard resolves :slug and requires editor/admin role for writes.
 */
@Controller("trips/:slug/invites")
@UseGuards(TripGuard)
export class InvitesAdminController {
  constructor(private readonly invites: InvitesService) {}

  @Post()
  create(@TripId() tripId: number, @Body() body: any, @Req() req: Request) {
    return this.invites.create(tripId, body, (req as any).user as AuthUser);
  }

  @Get()
  list(@TripId() tripId: number) {
    return this.invites.list(tripId);
  }

  @Delete(":id")
  revoke(@TripId() tripId: number, @Param("id") id: string, @Req() req: Request) {
    return this.invites.revoke(tripId, id, (req as any).user as AuthUser);
  }
}

/**
 * Public unauthenticated lookup for /invite/:token landing page.
 */
@Controller("public/invite")
export class InvitesPublicController {
  constructor(private readonly invites: InvitesService) {}

  @Get(":token")
  async info(@Param("token") token: string) {
    const inv = await this.invites.resolve(token);
    return {
      role: inv.role,
      expiresAt: inv.expiresAt,
      trip: inv.trip,
    };
  }
}
