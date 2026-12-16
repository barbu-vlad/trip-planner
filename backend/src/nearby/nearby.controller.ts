import {
  BadRequestException,
  Controller,
  Get,
  Query,
  ServiceUnavailableException,
} from "@nestjs/common";
import { NearbyService } from "./nearby.service";

@Controller("nearby")
export class NearbyController {
  constructor(private readonly nearby: NearbyService) {}

  /**
   * Public nearby-POI proxy (same trust level as /api/rates — it only ever
   * returns public OpenStreetMap data): cached Overpass elements for the
   * points around (lat, lng) within `radius` metres.
   */
  @Get()
  async get(
    @Query("lat") latRaw: string,
    @Query("lng") lngRaw: string,
    @Query("radius") radiusRaw?: string
  ) {
    const lat = Number(latRaw);
    const lng = Number(lngRaw);
    const radius = Number(radiusRaw ?? 200);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90)
      throw new BadRequestException("lat must be a number in [-90, 90]");
    if (!Number.isFinite(lng) || lng < -180 || lng > 180)
      throw new BadRequestException("lng must be a number in [-180, 180]");
    if (!Number.isFinite(radius) || radius < 50 || radius > 2000)
      throw new BadRequestException("radius must be a number in [50, 2000]");
    try {
      return await this.nearby.getNearby(lat, lng, Math.round(radius));
    } catch {
      throw new ServiceUnavailableException("Overpass API unreachable");
    }
  }
}