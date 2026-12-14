import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { Request } from "express";
import { TripGuard, TripId, type AuthUser } from "../auth/auth.guards";
import { CostsService } from "./costs.service";
import { ENTITIES, EntityConfig } from "./entities.config";

/**
 * Generic trip-content CRUD controller. Every route is trip-scoped and
 * guarded (TripGuard resolves :slug → tripId and enforces membership;
 * writes need the editor role).
 *
 * Routes (per entity, under /api/trips/:slug/<entity>):
 *   GET    /                    list with assignments + payers
 *   GET    /:id                 single raw row
 *   POST   /                    create (201)
 *   PUT    /:id                 update (stamps updated_by/at)
 *   DELETE /:id                 delete
 *   PUT    /:id/assignments     replace per-user cost assignments
 *   PUT    /:id/payers          replace who actually paid
 */
@Controller()
@UseGuards(TripGuard)
abstract class EntityCrudController {
  protected abstract readonly cfg: EntityConfig;

  constructor(protected readonly costs: CostsService) {}

  @Get()
  list(@TripId() tripId: number) {
    return this.costs.list(this.cfg, tripId);
  }

  @Get(":id")
  getOne(@TripId() tripId: number, @Param("id") id: string) {
    return this.costs.getOne(this.cfg, tripId, id);
  }

  @Post()
  create(@TripId() tripId: number, @Body() body: any, @Req() req: Request) {
    return this.costs.create(this.cfg, tripId, body, (req as any).user as AuthUser);
  }

  @Put(":id")
  update(
    @TripId() tripId: number,
    @Param("id") id: string,
    @Body() body: any,
    @Req() req: Request
  ) {
    return this.costs.update(this.cfg, tripId, id, body, (req as any).user as AuthUser);
  }

  @Delete(":id")
  remove(@TripId() tripId: number, @Param("id") id: string, @Req() req: Request) {
    return this.costs.remove(this.cfg, tripId, id, (req as any).user as AuthUser);
  }

  @Put(":id/:kind")
  putRelations(
    @TripId() tripId: number,
    @Param("id") id: string,
    @Param("kind") kind: string,
    @Body() body: any,
    @Req() req: Request
  ) {
    return this.costs.putRelations(this.cfg, tripId, id, kind, body, (req as any).user as AuthUser);
  }
}

@Controller("trips/:slug/accommodations")
export class AccommodationsController extends EntityCrudController {
  protected readonly cfg = ENTITIES.accommodations;
  constructor(costs: CostsService) {
    super(costs);
  }
}

@Controller("trips/:slug/flights")
export class FlightsCrudController extends EntityCrudController {
  protected readonly cfg = ENTITIES.flights;
  constructor(costs: CostsService) {
    super(costs);
  }
}

@Controller("trips/:slug/activities")
export class ActivitiesController extends EntityCrudController {
  protected readonly cfg = ENTITIES.activities;
  constructor(costs: CostsService) {
    super(costs);
  }
}

@Controller("trips/:slug/transports")
export class TransportsController extends EntityCrudController {
  protected readonly cfg = ENTITIES.transports;
  constructor(costs: CostsService) {
    super(costs);
  }
}