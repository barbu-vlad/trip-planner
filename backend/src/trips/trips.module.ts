import { Module } from "@nestjs/common";
import { AuthModule } from "../auth/auth.module";
import { RatesModule } from "../rates/rates.module";
import { AdminController, TripSummaryController, TripsController } from "./trips.controller";
import { TripsService } from "./trips.service";

@Module({
  imports: [AuthModule, RatesModule],
  controllers: [TripsController, TripSummaryController, AdminController],
  providers: [TripsService],
  exports: [TripsService],
})
export class TripsModule {}