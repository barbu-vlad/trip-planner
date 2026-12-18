import { Module } from "@nestjs/common";
import { DbModule } from "./db/db.module";
import { AuditModule } from "./audit/audit.module";
import { AuthModule } from "./auth/auth.module";
import { TripsModule } from "./trips/trips.module";
import { CostsModule } from "./costs/costs.module";
import { RatesModule } from "./rates/rates.module";
import { FlightsModule } from "./flights/flights.module";
import { McpModule } from "./mcp/mcp.module";
import { AssistantModule } from "./assistant/assistant.module";
import { ShareModule } from "./share/share.module";
import { InvitesModule } from "./invites/invites.module";
import { NearbyModule } from "./nearby/nearby.module";
import { HealthController } from "./health/health.controller";
import { SeedService } from "./seed/seed.service";

/**
 * Root module. DbModule and AuditModule are global (the pg pool and the
 * audit writer are used everywhere); feature modules own their controllers.
 * SeedService is instantiated here so main.ts can run the boot sequence
 * (wait-for-DB → schema → founding trip → admin → seed → background jobs).
 */
@Module({
  imports: [
    DbModule,
    AuditModule,
    AuthModule,
    TripsModule,
    CostsModule,
    RatesModule,
    FlightsModule,
    McpModule,
    AssistantModule,
    ShareModule,
    InvitesModule,
    NearbyModule,
  ],
  controllers: [HealthController],
  providers: [SeedService],
})
export class AppModule {}